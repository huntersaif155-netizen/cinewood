// Cinewood Duels — /v1/duels*

import { getDoc, setDoc, runQuery, runTransaction } from '../lib/firestore.js';
import { getDuelsConfig } from '../lib/config.js';
import { json, forbidden, notFound, validation } from '../lib/response.js';

const VOTING_WINDOW_MS = 72 * 60 * 60 * 1000;

async function notifyInbox(env, uid, payload) {
  const autoId = crypto.randomUUID();
  await setDoc(env, `users/${uid}/inbox/${autoId}`, { read: false, createdAt: new Date().toISOString(), ...payload });
}

// POST /v1/duels/:candidateId/start
async function startDuel(request, env, caller, candidateId) {
  const config = await getDuelsConfig(env);

  const result = await runTransaction(env, async (tx) => {
    const candidate = await tx.get(`duelCandidates/${candidateId}`);
    if (!candidate) throw notFound('candidate not found');
    if (candidate.userA.uid !== caller.uid && candidate.userB.uid !== caller.uid) throw forbidden('not a party to this candidate');

    if (candidate.status === 'started' && candidate.duelId) {
      // Idempotent: the second caller (or a client retry) gets the same duel back, 200 not a new row.
      return { duelId: candidate.duelId, alreadyStarted: true };
    }
    // A duel only ever starts by one party challenging and the OTHER party
    // accepting — this is the accept step, not an open-ended "start".
    if (candidate.status !== 'challenged') {
      throw Object.assign(new Error('this candidate has no pending challenge to accept — send a challenge first'), { code: 'FAILED_PRECONDITION' });
    }
    if (candidate.challengedBy === caller.uid) {
      throw forbidden('only the challenged party can accept — the challenger is still waiting on a response');
    }

    const duelId = crypto.randomUUID();
    const contestants = [candidate.userA.uid, candidate.userB.uid];
    tx.set(`duels/${duelId}`, {
      contentId: candidate.contentId, contentName: candidate.contentName, posterUrl: candidate.posterUrl, mediaType: candidate.mediaType,
      candidateId, contestants,
      ratings: { [candidate.userA.uid]: candidate.userA.stars, [candidate.userB.uid]: candidate.userB.stars },
      diff: candidate.diff,
      status: 'ongoing', result: null, winnerUid: null,
      startedAt: new Date().toISOString(), endedDebateAt: null, endedDebateBy: null, votingDeadline: null, finalizedAt: null,
      messageCount: 0, likeCount: 0,
      communityVoteCountA: 0, communityVoteCountB: 0, communityVoteCountTotal: 0,
      judgeVoteCountA: 0, judgeVoteCountB: 0, judgeVoteCountTotal: 0, voteGapAbs: 0,
      votingMode: null, // snapshotted at end-debate time, see routes/duels.js#endDuel
      xpAwarded: false, public: true,
    });
    tx.update(`duelCandidates/${candidateId}`, { status: 'started', duelId, updatedAt: new Date().toISOString() });
    return { duelId, alreadyStarted: false };
  });

  if (!result.alreadyStarted) {
    const duel = await getDoc(env, `duels/${result.duelId}`);
    await Promise.all(duel.contestants.map((uid) => {
      const otherUid = duel.contestants.find((u) => u !== uid);
      return notifyInbox(env, uid, { type: 'duel_started', userId: otherUid, userName: null, contentId: duel.contentId, contentName: duel.contentName, extra: { duelId: result.duelId } })
        .catch((err) => console.error('duel_started notify failed', err.message));
    }));
  }

  return json({ duelId: result.duelId }, result.alreadyStarted ? 200 : 201);
}

// POST /v1/duels/:duelId/end  ("I'm Done")
async function endDuel(request, env, caller, duelId) {
  const config = await getDuelsConfig(env);

  const result = await runTransaction(env, async (tx) => {
    const duel = await tx.get(`duels/${duelId}`);
    if (!duel) throw notFound('duel not found');
    if (!duel.contestants.includes(caller.uid)) throw forbidden('not a contestant in this duel');

    if (duel.status !== 'ongoing') {
      // Already ended (by the other contestant, or auto-closed) — idempotent no-op.
      return { alreadyEnded: true };
    }

    const endedAt = new Date();
    const deadline = new Date(endedAt.getTime() + VOTING_WINDOW_MS);
    tx.update(`duels/${duelId}`, {
      status: 'in_jury',
      endedDebateAt: endedAt.toISOString(),
      endedDebateBy: caller.uid,
      votingDeadline: deadline.toISOString(),
      votingMode: config.votingMode, // snapshot — see Phase 1 design §7
    });
    return { alreadyEnded: false, deadline: deadline.toISOString() };
  });

  if (!result.alreadyEnded) {
    const duel = await getDoc(env, `duels/${duelId}`);
    await Promise.all(duel.contestants.map((uid) =>
      notifyInbox(env, uid, { type: 'duel_voting_started', userId: duel.contestants.find((u) => u !== uid), userName: null, contentId: duel.contentId, contentName: duel.contentName, extra: { duelId, votingDeadline: result.deadline } })
        .catch((err) => console.error('duel_voting_started notify failed', err.message))
    ));
  }

  return json({ ok: true, alreadyEnded: result.alreadyEnded });
}

// GET /v1/duels/:duelId
async function getDuel(request, env, caller, duelId) {
  const duel = await getDoc(env, `duels/${duelId}`);
  if (!duel) throw notFound('duel not found');
  return json({ duel });
}

// GET /v1/duels/:duelId/results
async function getResults(request, env, caller, duelId) {
  const duel = await getDoc(env, `duels/${duelId}`);
  if (!duel) throw notFound('duel not found');
  if (duel.status !== 'finished') return json({ final: false, duel });
  const config = await getDuelsConfig(env);
  return json({
    final: true,
    result: duel.result, winnerUid: duel.winnerUid, votingMode: duel.votingMode,
    community: { a: duel.communityVoteCountA, b: duel.communityVoteCountB },
    judge: { a: duel.judgeVoteCountA, b: duel.judgeVoteCountB },
    contestants: duel.contestants,
    // See config.js's shareBaseUrl — swapping that one field (no redeploy)
    // is all it takes to point every future share at the real site.
    shareUrl: `${config.shareBaseUrl}/duel/${duelId}`,
  });
}

// GET /v1/duels — Arena feed. See Phase 1 design §6 for the per-sort indexing rationale.
const SORTS = {
  recent: { field: 'startedAt', direction: 'DESCENDING' },
  recently_finished: { field: 'finalizedAt', direction: 'DESCENDING' },
  most_liked: { field: 'likeCount', direction: 'DESCENDING' },
  most_discussed: { field: 'messageCount', direction: 'DESCENDING' },
  most_judge_votes: { field: 'judgeVoteCountTotal', direction: 'DESCENDING' },
  closest_contest: { field: 'voteGapAbs', direction: 'ASCENDING' },
  biggest_gap: { field: 'diff', direction: 'DESCENDING' },
};

async function listDuels(request, env) {
  const url = new URL(request.url);
  const status = url.searchParams.get('status'); // ongoing | in_jury | finished | undefined (all)
  const result = url.searchParams.get('result'); // draw | insufficient_votes | undefined
  const contestantUid = url.searchParams.get('contestantUid'); // Phase 5: personal duel history
  const sortKey = url.searchParams.get('sort') || 'recent';
  const limit = Math.min(parseInt(url.searchParams.get('limit') || '30', 10), 50);
  const sort = SORTS[sortKey] || SORTS.recent;

  const filters = [{ fieldFilter: { field: { fieldPath: 'public' }, op: 'EQUAL', value: { booleanValue: true } } }];
  if (status) filters.push({ fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: status } } });
  if (result) filters.push({ fieldFilter: { field: { fieldPath: 'result' }, op: 'EQUAL', value: { stringValue: result } } });
  // No auth check on this route (see the no-auth GET routes in index.js) —
  // contestantUid only ever narrows results to a public duel's public
  // contestants array, nothing private leaks by passing someone else's uid.
  if (contestantUid) filters.push({ fieldFilter: { field: { fieldPath: 'contestants' }, op: 'ARRAY_CONTAINS', value: { stringValue: contestantUid } } });

  const rows = await runQuery(env, '', {
    from: [{ collectionId: 'duels' }],
    where: { compositeFilter: { op: 'AND', filters } },
    orderBy: [{ field: { fieldPath: sort.field }, direction: sort.direction }],
    limit,
  });

  if (sortKey === 'trending') {
    // Computed over this page only, not the whole collection (design §6).
    const now = Date.now();
    rows.sort((a, b) => trendingScore(b, now) - trendingScore(a, now));
  }

  return json({ duels: rows });
}

function trendingScore(duel, now) {
  const ageHours = Math.max(1, (now - new Date(duel.startedAt).getTime()) / 3_600_000);
  return (duel.likeCount || 0) * 1 + (duel.messageCount || 0) * 1.5 + 100 / ageHours;
}

export { startDuel, endDuel, getDuel, getResults, listDuels };
