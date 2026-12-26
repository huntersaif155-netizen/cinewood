// Cinewood Duels — appConfig/duels reader
// ---------------------------------------------------------------------------
// Admin-editable server config (Phase 1 design §7), read directly from the
// existing appConfig-as-admin-panel doc your app already uses elsewhere.
// Cached for 30s per isolate: cheap enough that a live mode-change propagates
// within half a minute, without a Firestore read on every single request.
// ---------------------------------------------------------------------------

import { getDoc } from './firestore.js';

const DEFAULTS = {
  votingMode: 'community',
  winnerXp: 50,
  participationXp: 10,
  communityVoteMinimum: 5,
  requireEmailVerified: true,
  judgeOfTheArena: { minWins: 30, minHours: 3000, minTitles: 300 },
  // Emails allowed to cast more than one test vote per duel (see routes/votes.js) —
  // edit this array on the appConfig/duels doc directly, no redeploy needed.
  devTestVoterEmails: [],
  // TODO(product): swap for the real Cinewood website once it exists, e.g.
  // "https://cinewood.app" — edit this one field on the appConfig/duels doc
  // and every future share link uses it immediately, no redeploy or app
  // update needed. Used by getResults() below to build each duel's shareUrl.
  // Until there's a real site behind it, the link just won't resolve for
  // anyone without the app — that's expected, not a bug.
  shareBaseUrl: 'https://cinewood.app',
};

let cached = null; // { value, expiresAt }

async function getDuelsConfig(env) {
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const doc = await getDoc(env, 'appConfig/duels');
  const value = { ...DEFAULTS, ...(doc || {}) };
  cached = { value, expiresAt: Date.now() + 30_000 };
  return value;
}

export { getDuelsConfig, DEFAULTS };
