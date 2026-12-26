// --- Developer allowlist -------------------------------------------------
// Add more emails here to grant additional people access to the
// Firestore Usage dashboard and other developer-only tooling.
export const DEVELOPER_EMAILS = [
  'businesswithuas155@gmail.com',
];

export function isDeveloperEmail(email) {
  if (!email) return false;
  return DEVELOPER_EMAILS.includes(email.toLowerCase());
}

// --- Firestore usage logging ---------------------------------------------
// Firestore has no built-in "reads/writes per user" counter, so this is a
// lightweight logging system built on top of it.
//
// Design goals (per the brief: "optimize to avoid excessive logging
// traffic or unnecessary Firestore costs"):
//  1. Every logged operation is queued in memory first, never written
//     individually — a screen that fires 5 reads on mount produces ONE
//     network round trip, not 5.
//  2. The queue is flushed in a single writeBatch: one doc per raw
//     operation in `usageLogs` (the detailed audit trail the brief asks
//     for) PLUS a handful of aggregate counter docs updated via
//     increment(), so the dashboard never has to scan the full log.
//  3. The dashboard reads ONLY the small aggregate docs (totals, ~30 daily
//     rollups, per-user docs, per-collection docs) — never the raw
//     `usageLogs` collection — so viewing the dashboard itself stays cheap
//     regardless of how much history has piled up.
//  4. Logging calls for `usageLogs`/`usageStats` themselves are ignored, so
//     the logger can never recursively log itself.
import {
  collection, doc, writeBatch, serverTimestamp, increment,
  query, orderBy, limit as fbLimit, getDocs, startAt, endAt,
  documentId, where,
} from 'firebase/firestore';
import { db, auth } from './firebase';

const IGNORED_COLLECTIONS = new Set(['usageLogs', 'usageStats']);

const FLUSH_INTERVAL_MS = 30000; // longer window = fewer aggregate-doc writes per session
const FLUSH_AT_QUEUE_SIZE = 100;

let queue = [];
let flushTimer = null;

function todayKey(d = new Date()) {
  return d.toISOString().slice(0, 10); // YYYY-MM-DD
}

function sanitizeId(value) {
  return String(value).replace(/[/\s]+/g, '_').slice(0, 200) || 'unknown';
}

/**
 * Call this right after any Firestore read/write/update/delete in db.js.
 * type: 'read' | 'write' | 'update' | 'delete'
 * collectionName: a short logical label, e.g. 'content', 'content/ratings',
 *   'users/watchlist', 'chats/messages'.
 * docId: the affected document id, when there is a single one.
 */
export function logOperation(type, collectionName, docId = null) {
  if (!collectionName || IGNORED_COLLECTIONS.has(collectionName)) return;
  const user = auth.currentUser;
  if (!user) return; // nothing to attribute the op to (e.g. pre-auth screens)

  queue.push({
    type,
    collectionName,
    docId: docId || null,
    uid: user.uid,
    email: user.email || 'unknown',
  });

  if (queue.length >= FLUSH_AT_QUEUE_SIZE) {
    flushQueue();
  } else if (!flushTimer) {
    flushTimer = setTimeout(flushQueue, FLUSH_INTERVAL_MS);
  }
}

export async function flushQueue() {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (queue.length === 0) return;
  const items = queue;
  queue = [];

  try {
    const batch = writeBatch(db);
    const dateKey = todayKey();

    const totals = { read: 0, write: 0, update: 0, delete: 0 };
    const perUser = {};
    const perCollection = {};

    items.forEach((item) => {
      // Raw per-operation docs used to be written unconditionally here —
      // one full document per logged read/write. Since reads are the vast
      // majority of calls, that silently doubled (or worse) the app's
      // actual Firestore WRITE volume just to log itself. The aggregate
      // counters below (via increment()) already capture full totals for
      // the dashboard, so raw docs are now kept only for 'write'/'update'/
      // 'delete' ops — the rarer, more worth-auditing ones — not reads.
      if (item.type !== 'read') {
        const logRef = doc(collection(db, 'usageLogs'));
        batch.set(logRef, {
          uid: item.uid,
          email: item.email,
          type: item.type,
          collection: item.collectionName,
          docId: item.docId,
          dateKey,
          createdAt: serverTimestamp(),
        });
      }

      totals[item.type] = (totals[item.type] || 0) + 1;

      if (!perUser[item.uid]) perUser[item.uid] = { email: item.email, read: 0, write: 0, update: 0, delete: 0 };
      perUser[item.uid][item.type]++;

      if (!perCollection[item.collectionName]) perCollection[item.collectionName] = { read: 0, write: 0, update: 0, delete: 0 };
      perCollection[item.collectionName][item.type]++;
    });

    batch.set(doc(db, 'usageStats', 'totals'), {
      reads: increment(totals.read),
      writes: increment(totals.write),
      updates: increment(totals.update),
      deletes: increment(totals.delete),
    }, { merge: true });

    batch.set(doc(db, 'usageStats', `daily_${dateKey}`), {
      dateKey,
      reads: increment(totals.read),
      writes: increment(totals.write),
      updates: increment(totals.update),
      deletes: increment(totals.delete),
    }, { merge: true });

    Object.entries(perUser).forEach(([uid, c]) => {
      batch.set(doc(db, 'usageStats', `user_${sanitizeId(uid)}`), {
        uid,
        email: c.email,
        reads: increment(c.read),
        writes: increment(c.write),
        updates: increment(c.update),
        deletes: increment(c.delete),
        total: increment(c.read + c.write + c.update + c.delete),
        lastActive: serverTimestamp(),
      }, { merge: true });
    });

    Object.entries(perCollection).forEach(([name, c]) => {
      batch.set(doc(db, 'usageStats', `collection_${sanitizeId(name)}`), {
        collection: name,
        reads: increment(c.read),
        writes: increment(c.write),
        updates: increment(c.update),
        deletes: increment(c.delete),
      }, { merge: true });
    });

    await batch.commit();
  } catch (e) {
    // Analytics must never break the app — drop this batch and move on.
  }
}

// --- Dashboard readers -----------------------------------------------------
// These intentionally never touch the raw `usageLogs` collection — only
// the small pre-aggregated docs above — so opening the dashboard costs a
// handful of document reads no matter how much usage history exists.

export async function getUsageTotals() {
  const snap = await getDocs(query(collection(db, 'usageStats'), where(documentId(), '==', 'totals')));
  if (snap.empty) return { reads: 0, writes: 0, updates: 0, deletes: 0 };
  const d = snap.docs[0].data();
  return { reads: d.reads || 0, writes: d.writes || 0, updates: d.updates || 0, deletes: d.deletes || 0 };
}

function sumDaily(dailyDocs) {
  return dailyDocs.reduce((sum, d) => {
    const data = d.data();
    return {
      reads: sum.reads + (data.reads || 0),
      writes: sum.writes + (data.writes || 0),
      updates: sum.updates + (data.updates || 0),
      deletes: sum.deletes + (data.deletes || 0),
    };
  }, { reads: 0, writes: 0, updates: 0, deletes: 0 });
}

// Fetches the last 30 daily rollup docs in ONE query (Firestore's `in`
// operator allows up to 30 values) and derives today/week/month from it —
// no per-day round trips.
export async function getUsageTimeWindows() {
  const days = Array.from({ length: 30 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - i);
    return `daily_${todayKey(d)}`;
  });

  const snap = await getDocs(query(
    collection(db, 'usageStats'),
    where(documentId(), 'in', days)
  ));
  const byId = new Map(snap.docs.map((d) => [d.id, d]));
  const ordered = days.map((id) => byId.get(id)).filter(Boolean);

  return {
    today: sumDaily(ordered.slice(0, 1)),
    week: sumDaily(ordered.slice(0, 7)),
    month: sumDaily(ordered),
  };
}

export async function getTopUsers(limitCount = 10) {
  const snap = await getDocs(query(
    collection(db, 'usageStats'),
    orderBy(documentId()),
    startAt('user_'),
    endAt('user_\uf8ff')
  ));
  return snap.docs
    .map((d) => d.data())
    .sort((a, b) => (b.total || 0) - (a.total || 0))
    .slice(0, limitCount);
}

export async function getCollectionBreakdown() {
  const snap = await getDocs(query(
    collection(db, 'usageStats'),
    orderBy(documentId()),
    startAt('collection_'),
    endAt('collection_\uf8ff')
  ));
  return snap.docs
    .map((d) => d.data())
    .sort((a, b) => {
      const totalA = (a.reads || 0) + (a.writes || 0) + (a.updates || 0) + (a.deletes || 0);
      const totalB = (b.reads || 0) + (b.writes || 0) + (b.updates || 0) + (b.deletes || 0);
      return totalB - totalA;
    });
}

// Bounded, optional "recent activity" feed — small `limit`, ordered by
// time, used for a "last N operations" list rather than any aggregate.
export async function getRecentOperations(limitCount = 20) {
  const snap = await getDocs(query(
    collection(db, 'usageLogs'),
    orderBy('createdAt', 'desc'),
    fbLimit(limitCount)
  ));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}
