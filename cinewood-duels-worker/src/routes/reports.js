// Cinewood Duels — POST /v1/judges/:reportedUid/reports
// ---------------------------------------------------------------------------
// CORRECTION from the original Phase 1 draft: this used to be nested under
// /v1/duels/:duelId/reports, requiring a duel to exist. But the schema
// always allowed duelId to be null (design §2's judgeReports sketch), and
// Phase 5's Judge Directory needs to report a judge in general — not tied
// to one specific duel. Moved to /v1/judges/:reportedUid/reports with
// duelId as an OPTIONAL body field instead of a required URL segment; the
// duel-existence check now only runs when a duelId is actually supplied.
//
// Reports are never client-readable (design §9) — this route only ever
// writes, nothing in this worker ever reads judgeReports back out to a client.
// ---------------------------------------------------------------------------

import { getDoc, setDoc } from '../lib/firestore.js';
import { json, notFound, validation } from '../lib/response.js';

const REASONS = new Set(['harassment', 'vote_manipulation', 'conflict_of_interest', 'spam', 'other']);

async function report(request, env, caller, reportedUid) {
  const body = await request.json().catch(() => ({}));
  const { duelId, voteId, reason, details } = body;
  if (!reportedUid) throw validation('reportedUid is required');
  if (!REASONS.has(reason)) throw validation(`reason must be one of: ${[...REASONS].join(', ')}`);
  if (reportedUid === caller.uid) throw validation('cannot report yourself');

  if (duelId) {
    const duel = await getDoc(env, `duels/${duelId}`);
    if (!duel) throw notFound('duel not found');
  }

  const dedupeKey = `${caller.uid}_${reportedUid}_${duelId || 'general'}_${voteId || ''}`;
  try {
    await setDoc(env, `judgeReports/${dedupeKey}`, {
      reportedUid, reporterUid: caller.uid, duelId: duelId || null, voteId: voteId || null,
      reason, details: details ? String(details).slice(0, 1000) : null,
      dedupeKey, status: 'open', createdAt: new Date().toISOString(), reviewedAt: null,
    }, { exists: false });
  } catch (err) {
    if (err.code === 'FAILED_PRECONDITION') {
      return json({ ok: true, alreadyReported: true }); // same reporter already filed this exact report
    }
    throw err;
  }

  return json({ ok: true, alreadyReported: false }, 201);
}

export { report };
