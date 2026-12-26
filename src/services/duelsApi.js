// Cinewood Duels — client data layer
// ---------------------------------------------------------------------------
// Two halves, matching the Phase 1 design's trust boundary (§5):
//   1. Trust-sensitive actions (start/end a duel, post a message, cast a
//      vote, ...) go through the cinewood-duels Worker via plain fetch,
//      same shape as services/tmdb.js.
//   2. Reads, and the one client-trusted write (the like button), go
//      directly against Firestore via the SDK — same as every other
//      real-time read elsewhere in this app (listenToMessages, etc.).
// Keeping both halves in one file so screens have a single import for
// "everything Duels" rather than needing to know which transport a given
// piece of data uses.
// ---------------------------------------------------------------------------

import {
  doc, collection, query, orderBy, onSnapshot, getDoc,
  setDoc, deleteDoc, updateDoc, increment, writeBatch, serverTimestamp,
} from 'firebase/firestore';
import { auth, db } from './firebase';

const DUELS_API_BASE = 'https://cinewood-duels.businesswithuas155.workers.dev/v1';

class DuelsApiError extends Error {
  constructor(status, message, body) {
    super(message);
    this.name = 'DuelsApiError';
    this.status = status;
    this.body = body;
  }
}

async function authedFetch(path, { method = 'GET', body } = {}) {
  const user = auth.currentUser;
  if (!user) throw new DuelsApiError(401, 'Not signed in');
  const idToken = await user.getIdToken();

  const res = await fetch(`${DUELS_API_BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${idToken}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  let json = null;
  try { json = await res.json(); } catch { /* empty/non-JSON body */ }

  if (!res.ok) {
    throw new DuelsApiError(res.status, (json && json.error) || `Duels API error (${res.status})`, json);
  }
  return json;
}

// Unauthenticated variant — for the Arena feed and read-only routes a
// signed-out state should never hard-fail; GET /v1/duels and GET /v1/judges
// don't require a token server-side either (see the Worker's ROUTES table).
async function publicFetch(path) {
  const res = await fetch(`${DUELS_API_BASE}${path}`);
  let json = null;
  try { json = await res.json(); } catch { /* empty/non-JSON body */ }
  if (!res.ok) throw new DuelsApiError(res.status, (json && json.error) || `Duels API error (${res.status})`, json);
  return json;
}

// ---------------------------------------------------------------------- //
// Candidates
// ---------------------------------------------------------------------- //

// Fire-and-forget by design (see ContentDetailScreen's call sites) — a
// failure here must never surface as a rating-save error. Callers should
// always .catch(() => {}) this, same convention as recordRatingAdded etc.
export function evaluateDuelCandidates(contentId) {
  return authedFetch('/duels/candidates', { method: 'POST', body: { contentId } });
}

export function getOpenDuelCandidates() {
  return authedFetch('/duels/candidates').then((r) => r.candidates);
}

export function ignoreDuelCandidate(candidateId) {
  return authedFetch(`/duels/candidates/${candidateId}/ignore`, { method: 'POST' });
}

// Sends a duel request to the other party — does NOT start the duel. They
// must separately accept with startDuel() below.
export function challengeDuelCandidate(candidateId) {
  return authedFetch(`/duels/candidates/${candidateId}/challenge`, { method: 'POST' });
}

// ---------------------------------------------------------------------- //
// Duels
// ---------------------------------------------------------------------- //

export function startDuel(candidateId) {
  return authedFetch(`/duels/${candidateId}/start`, { method: 'POST' }).then((r) => r.duelId);
}

export function endDuel(duelId) {
  return authedFetch(`/duels/${duelId}/end`, { method: 'POST' });
}

export function getDuel(duelId) {
  return publicFetch(`/duels/${duelId}`).then((r) => r.duel);
}

export function getDuelResults(duelId) {
  return publicFetch(`/duels/${duelId}/results`);
}

// filters: { status?, result?, sort?, limit? } — see Worker routes/duels.js's SORTS map for valid `sort` values.
export function listDuels(filters = {}) {
  const params = new URLSearchParams(Object.entries(filters).filter(([, v]) => v != null));
  const qs = params.toString();
  return publicFetch(`/duels${qs ? `?${qs}` : ''}`).then((r) => r.duels);
}

export function postDuelMessage(duelId, text, clientMessageId) {
  return authedFetch(`/duels/${duelId}/messages`, { method: 'POST', body: { text, clientMessageId } }).then((r) => r.message);
}

// opts: { testSlot?, forcePool? } — dev-only, only honored server-side for
// allowlisted dev emails (config.devTestVoterEmails). See worker's
// routes/votes.js header for how this lets one dev account cast several
// test votes per duel.
export function castDuelVote(duelId, votedFor, verdict, opts = {}) {
  return authedFetch(`/duels/${duelId}/votes`, { method: 'POST', body: { votedFor, verdict, ...opts } });
}

export function inviteJudge(duelId, judgeUid) {
  return authedFetch(`/duels/${duelId}/invitations`, { method: 'POST', body: { judgeUid } });
}

// CORRECTED (Phase 5): reporting is duel-agnostic — duelId is an optional
// body field now, not a required URL segment, so a judge can be reported
// from the general directory, not only from inside a specific duel. See
// cinewood-duels-worker's routes/reports.js header for the full reasoning.
export function reportJudge(reportedUid, { duelId, voteId, reason, details } = {}) {
  return authedFetch(`/judges/${reportedUid}/reports`, { method: 'POST', body: { duelId, voteId, reason, details } });
}

// filters: { arenaOnly?, sort?, limit? }
export function listJudges(filters = {}) {
  const params = new URLSearchParams(Object.entries(filters).filter(([, v]) => v != null));
  const qs = params.toString();
  return publicFetch(`/judges${qs ? `?${qs}` : ''}`).then((r) => r.judges);
}

// ---------------------------------------------------------------------- //
// Direct Firestore — reads, and the one client-trusted write (likes).
// ---------------------------------------------------------------------- //

// Live duel doc — status flips (ongoing -> in_jury -> finished), counters,
// all update in real time without polling the Worker.
export function listenToDuel(duelId, callback) {
  return onSnapshot(doc(db, 'duels', duelId), (snap) => {
    callback(snap.exists() ? { id: snap.id, ...snap.data() } : null);
  }, (err) => {
    if (err.code !== 'permission-denied') console.warn('Duel listener error:', err.message);
  });
}

// Oldest-first transcript — mirrors listenToMessages' shape in services/db.js.
export function listenToDuelMessages(duelId, callback) {
  const q = query(collection(db, 'duels', duelId, 'messages'), orderBy('createdAt', 'asc'));
  return onSnapshot(q, (snap) => {
    callback(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
  }, (err) => {
    if (err.code !== 'permission-denied') console.warn('Duel messages listener error:', err.message);
  });
}

// The signed-in user's own vote on this duel, or null if they haven't voted
// (or aren't allowed to read anyone else's — rules restrict this to the
// voter's own doc, see firestore.rules' duels/{duelId}/votes/{voterUid}).
export function listenToMyVote(duelId, callback) {
  const uid = auth.currentUser?.uid;
  if (!uid) { callback(null); return () => {}; }
  return onSnapshot(doc(db, 'duels', duelId, 'votes', uid), (snap) => {
    callback(snap.exists() ? { id: snap.id, ...snap.data() } : null);
  }, (err) => {
    if (err.code !== 'permission-denied') console.warn('Vote listener error:', err.message);
  });
}

export function listenToMyDuelLike(duelId, callback) {
  const uid = auth.currentUser?.uid;
  if (!uid) { callback(false); return () => {}; }
  return onSnapshot(doc(db, 'duels', duelId, 'likes', uid), (snap) => callback(snap.exists()), (err) => {
    if (err.code !== 'permission-denied') console.warn('Like listener error:', err.message);
  });
}

// Toggles both the existence-doc and the parent duel's likeCount in one
// batch — matches firestore.rules' duels/{duelId} update rule exactly
// (affectedKeysOnly(['likeCount']) && exactly +1/-1), so this never needs
// the Worker.
export async function toggleDuelLike(duelId, currentlyLiked) {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const batch = writeBatch(db);
  const likeRef = doc(db, 'duels', duelId, 'likes', uid);
  const duelRef = doc(db, 'duels', duelId);
  if (currentlyLiked) {
    batch.delete(likeRef);
    batch.update(duelRef, { likeCount: increment(-1) });
  } else {
    batch.set(likeRef, { createdAt: serverTimestamp() });
    batch.update(duelRef, { likeCount: increment(1) });
  }
  await batch.commit();
}

// Single-judge read — direct Firestore (judgeProfiles/{uid} is publicly
// readable per firestore.rules), same reasoning as every other read in this
// section: no need to round-trip the Worker for data the rules already let
// the client see for itself.
export async function getJudgeProfile(uid) {
  const snap = await getDoc(doc(db, 'judgeProfiles', uid));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

// Small local id — only needs to be unique per send-attempt (for the
// Worker's retry-dedupe, see routes/messages.js), not cryptographically
// random, so no new dependency (expo-crypto / uuid) for this alone.
export function makeClientMessageId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export { DuelsApiError };
