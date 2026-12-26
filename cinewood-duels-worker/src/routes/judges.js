// Cinewood Duels — GET /v1/judges
// Public judgeProfiles only — trustScore/votingSuspendedUntil/titleRevoked
// live on judgeProfilesInternal, which this route never touches (design §8).

import { runQuery } from '../lib/firestore.js';
import { json } from '../lib/response.js';

const SORTS = {
  wins: { field: 'verifiedWins', direction: 'DESCENDING' },
  titles: { field: 'titlesRatedCount', direction: 'DESCENDING' },
  recent: { field: 'lastActiveAt', direction: 'DESCENDING' },
};

async function listJudges(request, env) {
  const url = new URL(request.url);
  const onlyArenaJudges = url.searchParams.get('arenaOnly') === 'true';
  const sortKey = url.searchParams.get('sort') || 'wins';
  const limit = Math.min(parseInt(url.searchParams.get('limit') || '30', 10), 50);
  const sort = SORTS[sortKey] || SORTS.wins;

  const filters = [];
  if (onlyArenaJudges) {
    filters.push({ fieldFilter: { field: { fieldPath: 'isJudgeOfTheArena' }, op: 'EQUAL', value: { booleanValue: true } } });
  }

  const structuredQuery = {
    from: [{ collectionId: 'judgeProfiles' }],
    orderBy: [{ field: { fieldPath: sort.field }, direction: sort.direction }],
    limit,
  };
  if (filters.length) structuredQuery.where = { compositeFilter: { op: 'AND', filters } };

  const rows = await runQuery(env, '', structuredQuery);
  return json({ judges: rows });
}

export { listJudges };
