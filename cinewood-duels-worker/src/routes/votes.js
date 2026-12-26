// Cinewood Duels — POST /v1/duels/:duelId/votes
// ---------------------------------------------------------------------------
// The one route where "don't trust the client" matters most: anyone can
// claim to be a qualified judge, so eligibility is always re-derived here
// from Firestore, never taken from the request body.
// ---------------------------------------------------------------------------

import { getDoc, runTransaction } from '../lib/firestore.js';
import { getDuelsConfig } from '../lib/config.js';
import { json, forbidden, notFound, validation } from '../lib/response.js';

async function resolvePool(env, caller, duel, config) {
  // Contestants can never vote in their own duel, in either pool.
  if (duel.contestants.includes(caller.uid)) throw forbidden('contestants cannot vote in their own duel');

  if (duel.votingMode === 'official_judge') {
    const profile = await getDoc(env, `judgeProfiles/${caller.uid}`);
    if (!profile || !profile.isJudgeOfTheArena) throw forbidden('official-judge mode: voter is not a qualified Judge of the Arena');
    const internal = await getDoc(env, `judgeProfilesInternal/${caller.uid}`);
    if (internal && internal.votingSuspendedUntil && new Date(internal.votingSuspendedUntil) > new Date()) {
      throw forbidden('voting is currently suspended for this judge');
    }
    if (internal && internal.titleRevoked) throw forbidden('judge title has been revoked');
    return 'official_judge';
  }

  // community mode
  if (config.requireEmailVerified && !caller.emailVerified) throw forbidden('community voting requires a verified email');
  return 'community';
}

// POST /v1/duels/:duelId/votes  { votedFor: uid, verdict?: string, testSlot?, forcePool? }
//
// testSlot / forcePool are dev-only knobs, only honored when caller.email is
// in config.devTestVoterEmails (see lib/config.js) — regular users sending
// them has zero effect, resolvePool() below still runs their real
// eligibility check unless they're allowlisted. This lets one dev account
// cast several "votes" (testSlot 1, 2, 3...) to populate both the community
// and official_judge tallies for testing, without needing real test accounts
// or a real judge profile. ALWAYS test this against a throwaway duel, not a
// live Arena one — testSlot votes land in the real vote counts.
async function castVote(request, env, caller, duelId) {
  const body = await request.json().catch(() => ({}));
  const { votedFor, verdict, testSlot, forcePool } = body;
  if (!votedFor) throw validation('votedFor is required');

  const config = await getDuelsConfig(env);
  const duel = await getDoc(env, `duels/${duelId}`);
  if (!duel) throw notFound('duel not found');
  if (duel.status !== 'in_jury') throw Object.assign(new Error('this duel is not currently open for voting'), { code: 'FAILED_PRECONDITION' });
  if (duel.votingDeadline && new Date(duel.votingDeadline) <= new Date()) {
    throw Object.assign(new Error('voting window has closed'), { code: 'FAILED_PRECONDITION' });
  }
  if (!duel.contestants.includes(votedFor)) throw validation('votedFor must be one of the two contestants');

  const isDevTester = (config.devTestVoterEmails || []).includes(caller.email);
  const useTestSlot = isDevTester && testSlot != null;

  let pool;
  if (isDevTester && (forcePool === 'community' || forcePool === 'official_judge')) {
    pool = forcePool; // skip eligibility checks entirely for an allowlisted tester
  } else {
    pool = await resolvePool(env, caller, duel, config);
  }
  const [uidA, uidB] = duel.contestants; // contestants[0]/[1] = A/B consistently, set at duel creation

  // Dev test votes live under their own voter-id namespace so they never
  // collide with the tester's own real one-vote-per-duel slot, and are
  // trivially identifiable/cleanable later (voteDocId starts with "__test_").
  const voteDocId = useTestSlot ? `__test_${caller.uid}_${testSlot}` : caller.uid;

  await runTransaction(env, async (tx) => {
    const existingVote = await tx.get(`duels/${duelId}/votes/${voteDocId}`);
    if (existingVote) {
      throw Object.assign(new Error(useTestSlot ? `test slot ${testSlot} already used in this duel` : 'you have already voted in this duel'), { code: 'FAILED_PRECONDITION' });
    }
    const current = await tx.get(`duels/${duelId}`);
    if (!current || current.status !== 'in_jury') {
      throw Object.assign(new Error('voting window closed while processing'), { code: 'FAILED_PRECONDITION' });
    }

    tx.set(`duels/${duelId}/votes/${voteDocId}`, {
      votedFor, pool, verdict: pool === 'official_judge' ? (verdict || null) : null,
      createdAt: new Date().toISOString(),
      ...(useTestSlot ? { test: true, castBy: caller.uid } : {}),
    });

    const forA = votedFor === uidA;
    const countField = pool === 'community' ? 'communityVoteCount' : 'judgeVoteCount';
    const newA = (current[`${countField}A`] || 0) + (forA ? 1 : 0);
    const newB = (current[`${countField}B`] || 0) + (forA ? 0 : 1);
    const updates = {
      [`${countField}A`]: newA,
      [`${countField}B`]: newB,
      [`${countField}Total`]: newA + newB,
    };
    // voteGapAbs (design §6, "Closest Contest") tracks whichever pool is
    // authoritative for this duel — snapshotted at end-debate time.
    if (pool === duel.votingMode) {
      updates.voteGapAbs = Math.abs(newA - newB);
    }
    tx.update(`duels/${duelId}`, updates);
  });

  return json({ ok: true, pool }, 201);
}

export { castVote };
