// Cinewood Duels — /v1/duels/candidates
// ---------------------------------------------------------------------------
// Two refinements over the Phase 1 design doc's §2/§3 sketch, made while
// wiring this against your actual services/db.js — noting them rather than
// silently deviating:
//
// 1. Rating docs use an AUTO-GENERATED id (`doc(collection(...))` in
//    addRating), not `ratings/{uid}` — so finding "did this friend rate
//    this title" is a query filtered on the rating doc's `userId` field,
//    not a direct doc read by uid.
//
// 2. Ratings carry a `visibility` field (everyone / everyone-except /
//    no-one-except / none) that the rest of Cinewood already enforces for
//    "who can see this rating." Candidate generation now respects it —
//    a 'none' (fully private) rating never becomes a Duel candidate, and
//    everyone-except/no-one-except are checked against the specific friend
//    being considered. This wasn't spelled out structurally in Phase 1;
//    doing anything less would leak a private rating's existence via the
//    Duels feature.
//
// Also introduces one extra candidate status not in the Phase 1 sketch:
// 'ineligible' — used when a later rating edit drops |diff| below 4 on a
// candidate the user never acted on (distinct from 'dismissed', which means
// the user explicitly ignored it — these should read differently in the UI
// and must be distinguishable for the "ineligible after rating change"
// requirement vs. "user dismissed" history).
// ---------------------------------------------------------------------------

import { getDoc, setDoc, runQuery, runTransaction } from '../lib/firestore.js';
import { json, forbidden, notFound, validation } from '../lib/response.js';

const MIN_DIFF = 4;

function candidateId(contentId, uidA, uidB) {
  const [low, high] = [uidA, uidB].sort();
  return `${contentId}_${low}_${high}`;
}

function isVisibleTo(rating, viewerUid) {
  if (rating.userId === viewerUid) return true;
  switch (rating.visibility || 'everyone') {
    case 'none': return false;
    case 'everyone': return true;
    case 'everyone-except': return !(rating.visibilityUserIds || []).includes(viewerUid);
    case 'no-one-except': return (rating.visibilityUserIds || []).includes(viewerUid);
    default: return true;
  }
}

async function getFriendUids(env, uid) {
  // FIX: the `parent` argument to runQuery must be the PARENT DOCUMENT path
  // only (`users/${uid}`) — the subcollection itself is named via
  // structuredQuery.from[].collectionId, never appended to the parent path.
  // Passing `users/${uid}/friends` as parent was invalid and made every
  // candidate-evaluation call fail outright (confirmed via wrangler tail —
  // "Document parent name ... lacks / at index N" / INVALID_ARGUMENT).
  const rows = await runQuery(env, `users/${uid}`, {
    from: [{ collectionId: 'friends' }],
    limit: 1000,
  });
  return new Set(rows.map((r) => r.id));
}

async function notifyInbox(env, uid, payload) {
  // Reuses the existing inbox shape (type/userId/userName/contentId/
  // contentName/extra/createdAt/read) — new `type` values only.
  const autoId = crypto.randomUUID();
  await setDoc(env, `users/${uid}/inbox/${autoId}`, {
    read: false,
    createdAt: new Date().toISOString(),
    ...payload,
  });
}

// POST /v1/duels/candidates  { contentId }
async function evaluateCandidates(request, env, caller) {
  const body = await request.json().catch(() => ({}));
  const { contentId } = body;
  if (!contentId) throw validation('contentId is required');

  const content = await getDoc(env, `content/${contentId}`);
  if (!content) throw notFound('content not found');

  // Same fix as getFriendUids above — parent is the parent DOCUMENT
  // (content/{contentId}), not the subcollection path itself.
  const allRatings = await runQuery(env, `content/${contentId}`, {
    from: [{ collectionId: 'ratings' }],
    limit: 500, // same bounded-per-title assumption the app's own ContentDetailScreen already makes
  });

  const myRating = allRatings.find((r) => r.userId === caller.uid);
  if (!myRating) {
    // Fire-and-forget caller (see design §3) raced ahead of propagation, or
    // this content has no rating from them (e.g. called for the wrong id).
    // Not an error — just nothing to do yet.
    return json({ candidatesCreated: 0, candidatesUpdated: 0, candidatesRemoved: 0 });
  }
  if ((myRating.visibility || 'everyone') === 'none') {
    return json({ candidatesCreated: 0, candidatesUpdated: 0, candidatesRemoved: 0, reason: 'rating is private' });
  }

  const friendUids = await getFriendUids(env, caller.uid);
  const candidates = allRatings.filter((r) => r.userId !== caller.uid && friendUids.has(r.userId) && isVisibleTo(r, caller.uid) && isVisibleTo(myRating, r.userId));

  let created = 0, updated = 0, removed = 0;

  for (const friendRating of candidates) {
    const diff = Math.abs(myRating.stars - friendRating.stars);
    const id = candidateId(contentId, caller.uid, friendRating.userId);
    const [lowUid, highUid] = [caller.uid, friendRating.userId].sort();
    const ratingByUid = { [caller.uid]: myRating.stars, [friendRating.userId]: friendRating.stars };

    const result = await runTransaction(env, async (tx) => {
      const existing = await tx.get(`duelCandidates/${id}`);

      if (!existing) {
        if (diff < MIN_DIFF) return { action: 'skip' };
        tx.set(`duelCandidates/${id}`, {
          // FIX: content docs store the poster under `thumbnailUrl`, not
          // `posterUrl` (see services/db.js's ensureContentDoc) — this was
          // reading a field that never existed, so every candidate/duel
          // card's poster image has been silently blank since Phase 2.
          contentId, contentName: content.name || content.title || null, posterUrl: content.thumbnailUrl || null, mediaType: content.mediaType || null,
          userA: { uid: lowUid, stars: ratingByUid[lowUid] },
          userB: { uid: highUid, stars: ratingByUid[highUid] },
          diff, status: 'candidate', dismissedBy: null, duelId: null,
          createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
        });
        return { action: 'created' };
      }

      // Already a live duel, or a pending challenge awaiting a response —
      // never touch it here.
      if (existing.status === 'started' || existing.status === 'challenged') return { action: 'skip' };

      if (existing.status === 'candidate') {
        if (diff < MIN_DIFF) {
          tx.update(`duelCandidates/${id}`, { status: 'ineligible', diff, updatedAt: new Date().toISOString() });
          return { action: 'removed' };
        }
        if (existing.diff !== diff) {
          tx.update(`duelCandidates/${id}`, { diff, userA: { uid: lowUid, stars: ratingByUid[lowUid] }, userB: { uid: highUid, stars: ratingByUid[highUid] }, updatedAt: new Date().toISOString() });
          return { action: 'updated' };
        }
        return { action: 'skip' };
      }

      // status is 'dismissed' or 'ineligible' — only revive on a MEANINGFUL
      // new rating change (design §3/§4): the diff must differ from what's
      // stored, and must now clear the threshold.
      if ((existing.status === 'dismissed' || existing.status === 'ineligible') && diff >= MIN_DIFF && existing.diff !== diff) {
        tx.update(`duelCandidates/${id}`, {
          status: 'candidate', diff, dismissedBy: null,
          userA: { uid: lowUid, stars: ratingByUid[lowUid] }, userB: { uid: highUid, stars: ratingByUid[highUid] },
          updatedAt: new Date().toISOString(),
        });
        return { action: 'created' }; // treated as a fresh candidate for notification purposes
      }
      return { action: 'skip' };
    });

    if (result.action === 'created') {
      created++;
      await Promise.all([caller.uid, friendRating.userId].map((uid) => {
        const otherUid = uid === caller.uid ? friendRating.userId : caller.uid;
        return notifyInbox(env, uid, {
          type: 'duel_candidate', userId: otherUid, userName: null,
          contentId, contentName: content.name || content.title || null,
          extra: { candidateId: id },
        }).catch((err) => console.error('duel_candidate notify failed', err.message));
      }));
    } else if (result.action === 'updated') updated++;
    else if (result.action === 'removed') removed++;
  }

  return json({ candidatesCreated: created, candidatesUpdated: updated, candidatesRemoved: removed });
}

// GET /v1/duels/candidates — open candidates AND pending challenges involving the caller
async function listCandidates(request, env, caller) {
  const baseQuery = (fieldPath) => ({
    from: [{ collectionId: 'duelCandidates' }],
    where: { compositeFilter: { op: 'AND', filters: [
      { fieldFilter: { field: { fieldPath: 'status' }, op: 'IN', value: { arrayValue: { values: [{ stringValue: 'candidate' }, { stringValue: 'challenged' }] } } } },
      { fieldFilter: { field: { fieldPath }, op: 'EQUAL', value: { stringValue: caller.uid } } },
    ] } },
    orderBy: [{ field: { fieldPath: 'updatedAt' }, direction: 'DESCENDING' }],
    limit: 100,
  });
  const [asA, asB] = await Promise.all([
    runQuery(env, '', baseQuery('userA.uid')),
    runQuery(env, '', baseQuery('userB.uid')),
  ]);
  const merged = [...asA, ...asB].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  return json({ candidates: merged });
}

// POST /v1/duels/candidates/:id/ignore
async function ignoreCandidate(request, env, caller, candidateIdParam) {
  const result = await runTransaction(env, async (tx) => {
    const existing = await tx.get(`duelCandidates/${candidateIdParam}`);
    if (!existing) throw notFound('candidate not found');
    if (existing.userA.uid !== caller.uid && existing.userB.uid !== caller.uid) throw forbidden('not a party to this candidate');
    // 'candidate' = ignoring a suggestion outright; 'challenged' = declining
    // a pending challenge (either party can back out of either state).
    if (existing.status !== 'candidate' && existing.status !== 'challenged') return { alreadyResolved: true };
    const dismissedBy = { ...(existing.dismissedBy || {}), [caller.uid]: new Date().toISOString() };
    tx.update(`duelCandidates/${candidateIdParam}`, { status: 'dismissed', dismissedBy, challengedBy: null, updatedAt: new Date().toISOString() });
    return { alreadyResolved: false };
  });
  return json({ ok: true, alreadyResolved: result.alreadyResolved });
}

// POST /v1/duels/candidates/:id/challenge — send a duel request to the other party.
// Does NOT create the duel. The other party must separately accept via
// POST /v1/duels/:candidateId/start (now gated to require this step first).
async function challengeCandidate(request, env, caller, candidateIdParam) {
  const result = await runTransaction(env, async (tx) => {
    const existing = await tx.get(`duelCandidates/${candidateIdParam}`);
    if (!existing) throw notFound('candidate not found');
    if (existing.userA.uid !== caller.uid && existing.userB.uid !== caller.uid) throw forbidden('not a party to this candidate');
    if (existing.status === 'challenged' && existing.challengedBy === caller.uid) return { alreadyChallenged: true };
    if (existing.status !== 'candidate') {
      throw Object.assign(new Error(`candidate is '${existing.status}', not eligible to challenge`), { code: 'FAILED_PRECONDITION' });
    }
    tx.update(`duelCandidates/${candidateIdParam}`, { status: 'challenged', challengedBy: caller.uid, updatedAt: new Date().toISOString() });
    return { alreadyChallenged: false, otherUid: existing.userA.uid === caller.uid ? existing.userB.uid : existing.userA.uid, contentId: existing.contentId, contentName: existing.contentName };
  });

  if (!result.alreadyChallenged) {
    await notifyInbox(env, result.otherUid, {
      type: 'duel_challenge', userId: caller.uid, userName: null,
      contentId: result.contentId, contentName: result.contentName,
      extra: { candidateId: candidateIdParam },
    }).catch((err) => console.error('duel_challenge notify failed', err.message));
  }
  return json({ ok: true, alreadyChallenged: result.alreadyChallenged });
}

export { evaluateCandidates, listCandidates, ignoreCandidate, challengeCandidate };
