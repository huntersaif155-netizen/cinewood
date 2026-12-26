// Cinewood Duels Worker — entry point
// ---------------------------------------------------------------------------
// A small hand-rolled router (no framework dependency — matches the style of
// your existing disappearing-messages-cleanup worker, which also has zero
// npm dependencies). See README.md for setup/deploy.
// ---------------------------------------------------------------------------

import { requireAuth } from './lib/authVerify.js';
import { withErrorHandling, json, error } from './lib/response.js';
import { evaluateCandidates, listCandidates, ignoreCandidate, challengeCandidate } from './routes/candidates.js';
import { startDuel, endDuel, getDuel, getResults, listDuels } from './routes/duels.js';
import { postMessage } from './routes/messages.js';
import { castVote } from './routes/votes.js';
import { invite } from './routes/invitations.js';
import { report } from './routes/reports.js';
import { listJudges } from './routes/judges.js';
import { runCronJob } from './cron/finalize.js';

// path pattern -> { method, handler, auth }. `auth:true` runs requireAuth
// first and passes the resulting { uid, email, emailVerified, name, picture }
// as the handler's 3rd argument; route params (e.g. :duelId) come after that.
const ROUTES = [
  { method: 'POST', pattern: /^\/v1\/duels\/candidates$/, auth: true, handler: (req, env, caller) => evaluateCandidates(req, env, caller) },
  { method: 'GET', pattern: /^\/v1\/duels\/candidates$/, auth: true, handler: (req, env, caller) => listCandidates(req, env, caller) },
  { method: 'POST', pattern: /^\/v1\/duels\/candidates\/([^/]+)\/ignore$/, auth: true, handler: (req, env, caller, id) => ignoreCandidate(req, env, caller, id) },
  { method: 'POST', pattern: /^\/v1\/duels\/candidates\/([^/]+)\/challenge$/, auth: true, handler: (req, env, caller, id) => challengeCandidate(req, env, caller, id) },

  { method: 'POST', pattern: /^\/v1\/duels\/([^/]+)\/start$/, auth: true, handler: (req, env, caller, id) => startDuel(req, env, caller, id) },
  { method: 'POST', pattern: /^\/v1\/duels\/([^/]+)\/end$/, auth: true, handler: (req, env, caller, id) => endDuel(req, env, caller, id) },
  { method: 'POST', pattern: /^\/v1\/duels\/([^/]+)\/messages$/, auth: true, handler: (req, env, caller, id) => postMessage(req, env, caller, id) },
  { method: 'POST', pattern: /^\/v1\/duels\/([^/]+)\/votes$/, auth: true, handler: (req, env, caller, id) => castVote(req, env, caller, id) },
  { method: 'POST', pattern: /^\/v1\/duels\/([^/]+)\/invitations$/, auth: true, handler: (req, env, caller, id) => invite(req, env, caller, id) },
  { method: 'POST', pattern: /^\/v1\/judges\/([^/]+)\/reports$/, auth: true, handler: (req, env, caller, id) => report(req, env, caller, id) },

  { method: 'GET', pattern: /^\/v1\/duels\/([^/]+)\/results$/, auth: false, handler: (req, env, _caller, id) => getResults(req, env, null, id) },
  { method: 'GET', pattern: /^\/v1\/duels\/([^/]+)$/, auth: false, handler: (req, env, _caller, id) => getDuel(req, env, null, id) },
  { method: 'GET', pattern: /^\/v1\/duels$/, auth: false, handler: (req, env) => listDuels(req, env) },
  { method: 'GET', pattern: /^\/v1\/judges$/, auth: false, handler: (req, env) => listJudges(req, env) },
];

async function handleFetch(request, env) {
  const url = new URL(request.url);

  // Manual cron trigger for testing, same pattern as your cleanup worker.
  if (url.pathname === '/run' && request.method === 'POST') {
    const provided = request.headers.get('X-Manual-Trigger');
    if (!provided || provided !== env.MANUAL_TRIGGER_SECRET) return error(401, 'unauthorized');
    const result = await runCronJob(env);
    return json(result);
  }

  for (const route of ROUTES) {
    if (route.method !== request.method) continue;
    const match = url.pathname.match(route.pattern);
    if (!match) continue;
    const params = match.slice(1);
    const caller = route.auth ? await requireAuth(request, env) : null;
    return route.handler(request, env, caller, ...params);
  }

  return error(404, 'no matching route');
}

export default {
  async fetch(request, env, ctx) {
    return withErrorHandling(handleFetch)(request, env, ctx);
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runCronJob(env).catch((err) => console.error('Duels cron job failed:', err.message)));
  },
};
