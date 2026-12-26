// Cinewood Duels — scheduled job (design §9)
// Run every 5 minutes (set in wrangler.toml). Each run:
//   1. Auto-closes `ongoing` duels idle for 7+ days (same "I'm Done" transition, endedDebateBy:'auto').
//   2. Finalizes `in_jury` duels whose votingDeadline has passed: tallies the
//      authoritative pool (duel.votingMode, snapshotted at end-debate time),
//      sets status/result/winnerUid, and — guarded by xpAwarded inside the
//      SAME transaction as the status flip — awards XP exactly once.
//   3. Syncs judgeProfiles.{wins,titlesRatedCount,watchedHoursVerified,
//      isJudgeOfTheArena} for both contestants after each finalize.
// ---------------------------------------------------------------------------

import { getDoc, setDoc, updateDoc, runQuery, runTransaction } from '../lib/firestore.js';
import { getDuelsConfig } from '../lib/config.js';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const PAGE_LIMIT = 200;

async function notifyInbox(env, uid, payload) {
  const autoId = crypto.randomUUID();
  await setDoc(env, `users/${uid}/inbox/${autoId}`, { read: false, createdAt: new Date().toISOString(), ...payload });
}

async function autoCloseIdleDebates(env) {
  const cutoff = new Date(Date.now() - SEVEN_DAYS_MS).toISOString();
  const rows = await runQuery(env, '', {
    from: [{ collectionId: 'duels' }],
    where: { compositeFilter: { op: 'AND', filters: [
      { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'ongoing' } } },
      { fieldFilter: { field: { fieldPath: 'startedAt' }, op: 'LESS_THAN_OR_EQUAL', value: { timestampValue: cutoff } } },
    ] } },
    limit: PAGE_LIMIT,
  });

  const config = await getDuelsConfig(env);
  let closed = 0;
  for (const duel of rows) {
    try {
      await runTransaction(env, async (tx) => {
        const current = await tx.get(`duels/${duel.id}`);
        if (!current || current.status !== 'ongoing') return; // already handled
        const endedAt = new Date();
        const deadline = new Date(endedAt.getTime() + 72 * 60 * 60 * 1000);
        tx.update(`duels/${duel.id}`, {
          status: 'in_jury', endedDebateAt: endedAt.toISOString(), endedDebateBy: 'auto',
          votingDeadline: deadline.toISOString(), votingMode: config.votingMode,
        });
      });
      closed++;
      await Promise.all(duel.contestants.map((uid) =>
        notifyInbox(env, uid, { type: 'duel_voting_started', userId: duel.contestants.find((u) => u !== uid), userName: null, contentId: duel.contentId, contentName: duel.contentName, extra: { duelId: duel.id, auto: true } })
          .catch((err) => console.error('auto-close notify failed', err.message))
      ));
    } catch (err) {
      console.error(`auto-close failed for duel ${duel.id}:`, err.message);
    }
  }
  return closed;
}

function computeResult(duel, config) {
  const pool = duel.votingMode === 'official_judge' ? 'judge' : 'community';
  const a = duel[`${pool}VoteCountA`] || 0;
  const b = duel[`${pool}VoteCountB`] || 0;
  const total = a + b;
  const minimum = pool === 'community' ? config.communityVoteMinimum : 1;
  if (total < minimum) return { result: 'insufficient_votes', winnerUid: null };
  if (a === b) return { result: 'draw', winnerUid: null };
  const winnerIndex = a > b ? 0 : 1;
  return { result: 'win', winnerUid: duel.contestants[winnerIndex] };
}

async function syncJudgeProfile(env, uid, config, { won }) {
  const [userDoc, existing] = await Promise.all([getDoc(env, `users/${uid}`), getDoc(env, `judgeProfiles/${uid}`)]);
  const badgeStats = (userDoc && userDoc.badgeStats) || {};
  const verifiedWins = (existing && existing.verifiedWins ? existing.verifiedWins : 0) + (won ? 1 : 0);
  const titlesRatedCount = badgeStats.ratingsCount || 0;
  const watchedHoursVerified = Math.round(((badgeStats.totalRuntimeMinutes || 0) / 60) * 10) / 10; // design §2's resolved source
  const { minWins, minHours, minTitles } = config.judgeOfTheArena;
  const isJudgeOfTheArena = verifiedWins >= minWins && watchedHoursVerified >= minHours && titlesRatedCount >= minTitles;
  const wasArenaJudge = !!(existing && existing.isJudgeOfTheArena);

  await setDoc(env, `judgeProfiles/${uid}`, {
    verifiedWins, titlesRatedCount, watchedHoursVerified, isJudgeOfTheArena,
    judgeOfTheArenaSince: isJudgeOfTheArena ? ((existing && existing.judgeOfTheArenaSince) || new Date().toISOString()) : null,
    lastActiveAt: new Date().toISOString(),
  });

  // Mirror onto the user doc as a plain top-level field — same convention
  // the client's existing badge system already uses for friendCount/
  // joinedAt (see services/badges.js's buildStats, which spreads
  // badgeStats then explicitly adds a couple of top-level fields on top).
  // This is what lets "Judge of the Arena" exist as a REAL badge in that
  // system (see data/badges.js) rather than a separate, parallel display —
  // the existing checkAndAwardBadges flow picks this up and runs the
  // normal unlock toast/modal the next time it evaluates, same as any
  // other badge, with no new client-side machinery needed.
  if (isJudgeOfTheArena !== !!(userDoc && userDoc.isJudgeOfTheArena)) {
    await updateDoc(env, `users/${uid}`, { isJudgeOfTheArena });
  }

  if (isJudgeOfTheArena && !wasArenaJudge) {
    await notifyInbox(env, uid, { type: 'judge_of_the_arena', userId: null, userName: null, contentId: null, contentName: null, extra: {} }).catch(() => {});
  }
}

async function finalizeExpiredVoting(env) {
  const now = new Date().toISOString();
  const rows = await runQuery(env, '', {
    from: [{ collectionId: 'duels' }],
    where: { compositeFilter: { op: 'AND', filters: [
      { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'in_jury' } } },
      { fieldFilter: { field: { fieldPath: 'votingDeadline' }, op: 'LESS_THAN_OR_EQUAL', value: { timestampValue: now } } },
    ] } },
    limit: PAGE_LIMIT,
  });

  const config = await getDuelsConfig(env);
  let finalized = 0;
  for (const duel of rows) {
    try {
      const outcome = await runTransaction(env, async (tx) => {
        const current = await tx.get(`duels/${duel.id}`);
        if (!current || current.status !== 'in_jury') return null; // already finalized by a prior overlapping tick
        if (current.xpAwarded) {
          // Status flip must have failed after XP was already committed in a
          // prior attempt — just finish the status flip, skip XP entirely.
          tx.update(`duels/${duel.id}`, { status: 'finished', finalizedAt: new Date().toISOString() });
          return { ...computeResult(current, config), xpAlreadyAwarded: true };
        }
        const { result, winnerUid } = computeResult(current, config);
        const updates = { status: 'finished', result, winnerUid, finalizedAt: new Date().toISOString(), xpAwarded: true };
        tx.update(`duels/${duel.id}`, updates);

        if (result === 'win') {
          const loserUid = current.contestants.find((u) => u !== winnerUid);
          const winnerUser = await tx.get(`users/${winnerUid}`);
          const loserUser = await tx.get(`users/${loserUid}`);
          tx.update(`users/${winnerUid}`, {
            duelStats: { wins: ((winnerUser && winnerUser.duelStats && winnerUser.duelStats.wins) || 0) + 1, xpFromDuels: ((winnerUser && winnerUser.duelStats && winnerUser.duelStats.xpFromDuels) || 0) + config.winnerXp },
          });
          tx.update(`users/${loserUid}`, {
            duelStats: { wins: (loserUser && loserUser.duelStats && loserUser.duelStats.wins) || 0, xpFromDuels: ((loserUser && loserUser.duelStats && loserUser.duelStats.xpFromDuels) || 0) + config.participationXp },
          });
        } else if (result === 'draw') {
          for (const uid of current.contestants) {
            const u = await tx.get(`users/${uid}`);
            tx.update(`users/${uid}`, { duelStats: { wins: (u && u.duelStats && u.duelStats.wins) || 0, xpFromDuels: ((u && u.duelStats && u.duelStats.xpFromDuels) || 0) + config.participationXp } });
          }
        }
        // insufficient_votes: no XP, by design (see Phase 2 README's stated policy)
        return { result, winnerUid, xpAlreadyAwarded: false };
      });

      if (!outcome) continue;
      finalized++;

      if (!outcome.xpAlreadyAwarded) {
        for (const uid of duel.contestants) {
          await syncJudgeProfile(env, uid, config, { won: outcome.result === 'win' && outcome.winnerUid === uid }).catch((err) => console.error(`judgeProfile sync failed for ${uid}:`, err.message));
        }
        await Promise.all(duel.contestants.map((uid) =>
          notifyInbox(env, uid, { type: 'duel_verdict', userId: duel.contestants.find((u) => u !== uid), userName: null, contentId: duel.contentId, contentName: duel.contentName, extra: { duelId: duel.id, result: outcome.result, won: outcome.winnerUid === uid } })
            .catch((err) => console.error('duel_verdict notify failed', err.message))
        ));
      }
    } catch (err) {
      console.error(`finalize failed for duel ${duel.id}:`, err.message);
    }
  }
  return finalized;
}

async function runCronJob(env) {
  const [closed, finalized] = [await autoCloseIdleDebates(env), await finalizeExpiredVoting(env)];
  return { autoClosed: closed, finalized };
}

export { runCronJob };
