// Cinewood Duels — POST /v1/duels/:duelId/invitations

import { getDoc, setDoc } from '../lib/firestore.js';
import { json, forbidden, notFound, validation } from '../lib/response.js';

async function invite(request, env, caller, duelId) {
  const body = await request.json().catch(() => ({}));
  const { judgeUid } = body;
  if (!judgeUid) throw validation('judgeUid is required');

  const duel = await getDoc(env, `duels/${duelId}`);
  if (!duel) throw notFound('duel not found');
  if (!duel.contestants.includes(caller.uid)) throw forbidden('only a contestant can invite a judge to their own duel');
  if (duel.status === 'finished') throw Object.assign(new Error('this duel has already finished'), { code: 'FAILED_PRECONDITION' });
  if (judgeUid === caller.uid || duel.contestants.includes(judgeUid)) throw validation('cannot invite a contestant as a judge');

  const judgeProfile = await getDoc(env, `judgeProfiles/${judgeUid}`);
  if (!judgeProfile) throw validation('that user is not in the judge directory');
  // Qualification bar for being invitable at all is deliberately looser than
  // voting eligibility in official_judge mode (resolvePool in routes/votes.js
  // still re-checks isJudgeOfTheArena at vote time) — an invite is just a
  // heads-up nudge, not a vote-casting permission grant.

  try {
    await setDoc(env, `duels/${duelId}/invitations/${judgeUid}`, {
      invitedBy: caller.uid, createdAt: new Date().toISOString(), remindedAt: null,
    }, { exists: false });
  } catch (err) {
    if (err.code === 'FAILED_PRECONDITION') {
      // Already invited — treat as "reminder suppressed" per design §8/§2, not an error.
      return json({ ok: true, alreadyInvited: true });
    }
    throw err;
  }

  const autoId = crypto.randomUUID();
  await setDoc(env, `users/${judgeUid}/inbox/${autoId}`, {
    type: 'judge_invited', userId: caller.uid, userName: null,
    contentId: duel.contentId, contentName: duel.contentName,
    extra: { duelId }, read: false, createdAt: new Date().toISOString(),
  });

  return json({ ok: true, alreadyInvited: false }, 201);
}

export { invite };
