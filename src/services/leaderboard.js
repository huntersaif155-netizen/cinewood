import { collection, getDocs, query, limit as fbLimit } from 'firebase/firestore';
import { db } from './firebase';
import { logOperation } from './usageLogger';

// Ranks off fields already denormalized onto the user doc (see
// services/badges.js, badgeStats.* increments alongside each rating,
// leaderboardStats.* written by getBadgeShelfData) rather than computed
// live here, since Firestore can't aggregate across all users on demand.
//
// Cinephile Level ranks (and displays) by XP rather than the coarser
// level number, level alone ties everyone within the same level
// together with nothing to break the tie; XP is the exact thing that
// produces the level, so ranking by it orders people correctly within a
// level too.
export const LEADERBOARD_CATEGORIES = [
  { key: 'movies', label: 'MOVIES WATCHED', field: 'badgeStats.moviesRatedCount', formatValue: (v) => `${v || 0} movies` },
  { key: 'shows', label: 'SHOWS WATCHED', field: 'badgeStats.showsRatedCount', formatValue: (v) => `${v || 0} shows` },
  { key: 'hours', label: 'HOURS WATCHED', field: 'badgeStats.totalRuntimeMinutes', formatValue: (v) => `${Math.round((v || 0) / 60)} hours` },
  // Only fully rated titles count here (a show with some seasons still
  // unrated does not). Accounts from before completedRatingsCount existed fall
  // back to ratingsCount, since all of their ratings are complete ones.
  { key: 'rated', label: 'TITLES RATED', field: 'badgeStats.completedRatingsCount', fallbackField: 'badgeStats.ratingsCount', formatValue: (v) => `${v || 0} titles` },
  { key: 'badges', label: 'BADGE COUNT', field: 'leaderboardStats.badgeCount', formatValue: (v) => `${v || 0} badges` },
  { key: 'level', label: 'CINEPHILE LEVEL', field: 'leaderboardStats.xp', formatValue: (v) => `${v || 0} XP` },
];

const TOP_N = 100;
// How many user docs to pull before ranking client-side. Firestore's
// `orderBy` was tried first and quietly breaks this: a doc that's simply
// never had the ranked field written to it (e.g. moviesRatedCount, which
// only exists once someone rates a movie after this feature shipped)
// doesn't just sort last, orderBy excludes it from the result set
// entirely, since it isn't in that field's index at all. With a handful
// of fields this new, that meant real users with real, different stats
// were showing up as "not enough activity." Pulling the whole pool with
// no orderBy and ranking here instead treats a missing field as 0, which
// is what it actually means, rather than "doesn't count." POOL_CAP is a
// deliberate ceiling for now: fine at hundreds of users, worth revisiting
// (a scheduled aggregation instead of a live client-side rank) well
// before it reaches thousands.
const POOL_CAP = 500;

function getAtPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

function mapDoc(d, field, fallbackField) {
  const data = d.data();
  return {
    uid: d.id,
    name: data.username || data.name || 'Cinewood user',
    photoURL: data.photoURL || null,
    value: getAtPath(data, field) ?? (fallbackField ? getAtPath(data, fallbackField) : undefined) ?? 0,
  };
}

// Every user ranked for one category, sorted desc, ties broken by
// Firestore's own stable doc order (fine for a leaderboard, an exact
// tie sharing adjacent ranks is expected here, not a bug). Callers slice
// to the top 100 for display and separately look up their own entry from
// the same list, so "your rank" is always consistent with what's shown,
// no separate query that could disagree with it.
export async function getFullLeaderboard(categoryKey) {
  const category = LEADERBOARD_CATEGORIES.find((c) => c.key === categoryKey) || LEADERBOARD_CATEGORIES[0];
  const snap = await getDocs(query(collection(db, 'users'), fbLimit(POOL_CAP)));
  logOperation('read', 'users');
  const ranked = snap.docs
    .map((d) => mapDoc(d, category.field, category.fallbackField))
    .sort((a, b) => b.value - a.value)
    .map((entry, i) => ({ ...entry, rank: i + 1 }));
  return ranked;
}

// Top 100 for one category, same data as getFullLeaderboard, just
// pre-sliced for the common case (rendering the board itself).
export async function getLeaderboard(categoryKey) {
  const full = await getFullLeaderboard(categoryKey);
  return full.slice(0, TOP_N);
}

// The current user's entry + exact rank, wherever they land, derived
// from the same full, ranked list getLeaderboard slices from, so it can
// never disagree with what's on screen.
export async function getMyRank(userId, categoryKey) {
  const full = await getFullLeaderboard(categoryKey);
  return full.find((e) => e.uid === userId) || null;
}
