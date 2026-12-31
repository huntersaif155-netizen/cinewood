import { deleteField,
  doc, getDoc, getDocFromServer, setDoc, updateDoc, increment, arrayUnion,
  collection, getDocs, serverTimestamp, getCountFromServer, writeBatch,
} from 'firebase/firestore';
import { db, auth } from './firebase';
import { logOperation } from './usageLogger';
import {
  BADGES, MAX_FEATURED_BADGES, HOT_TAKE_MIN_COMMUNITY_RATINGS, HOT_TAKE_MIN_GAP,
  computeXP, computeLevelInfo, computeRatingActivityXP, isObscureTitle,
  ACTIVITY_XP_FORMULA_VERSION,
} from '../data/badges';
import { getUserRatings, getWatchlist, updateContentTmdbMeta, updateContentRuntime, updateContentTmdbRating } from './db';
import { isPartialRating, countedRuntimeMinutes } from './seasonRatings';
import { getPrivacySettings, canView } from './privacy';
import { getTMDbDetails } from './tmdb';
import { captureException } from './errorReporting';

// ----------------------------------------------------------------------------
// Storage shape
//   users/{uid}.badgeStats = {
//     ratingsCount, perfectScores, highRatings, horrorRatings,
//     genresRated: string[], watchlistSize, watchlistConversions,
//     nightOwlRatings, firstToRateCount,
//     currentStreak, longestStreak, lastRatingDate ("YYYY-MM-DD", local),
//     ratingSum,               // for Harsh Critic's average-rating compare
//     comebacks, maxSameDayRatings, reviewsWritten, classicRatings,
//
//     --- v2 (progressive badges + new catalog) ---
//     decadesRated: string[]           // e.g. "1990", one entry per decade
//     directorCounts: { [safeKey]: count }, directorMaxCount
//     collectionCounts: { [tmdbCollectionId]: count }, collectionMaxCount
//     franchiseCompletions: string[]   // TMDb collection ids fully rated
//     obscureRatingsCount              // see data/badges.js HIDDEN_GEM_RULE
//     hotTakeCount                     // ratings that disagreed with the
//                                       // community average by 4+ stars
//     ratingEditCount, bigRatingChangeCount
//     recentRatingTimestamps: number[] // capped rolling window, for
//                                       // Movie Marathoner's 7-day count
//     max7DayRatings
//     activeDaysCount, weekendDaysCount, lastWeekendKey
//     predictionsTotal, predictionsCorrect       // services/predictions.js
//     successfulRecommendationCount, distinctRecommendedFriends: string[]
//     bestSharedRatingsCount, bestTasteMatchPercent  // from CompatibilityScreen
//   }
//   users/{uid}.joinedAt: ISO string (Firebase Auth creationTime, set once
//     in db.js ensureUserProfile, real signup date, not app-update order)
//   users/{uid}.badgeStatsBackfilled: bool, see backfillBadgeStatsIfNeeded
//   users/{uid}.badgeStatsSchemaVersion: number, bumps when a new stat
//     needs a one-time backfill pass (see backfillBadgeStatsIfNeeded)
//   users/{uid}.featuredBadgeIds: string[] (max 5), what shows on the
//     Profile screen before "See all"
//   users/{uid}/badges/{badgeId} = { earnedAt: serverTimestamp(), level? }
//    (`level` is only present on progressive badges; the SAME doc is
//     updated in place as the badge levels up (never a new doc per level).
// ----------------------------------------------------------------------------

// Bump this whenever a new v2 stat is added that needs reconstructing from
// existing history, see backfillBadgeStatsIfNeeded. Existing users get the
// new fields backfilled once; nothing is ever wiped.
const BADGE_STATS_SCHEMA_VERSION = 2;

// Firestore map keys can't safely be arbitrary free text (dots, slashes,
// long unicode names), this makes a short, stable, collision-resistant
// key for a director/collection map entry without needing to store or read
// anything extra to compute it.
function safeMapKey(raw) {
  const clean = String(raw || 'unknown').toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40);
  return clean || 'unknown';
}

function maxOfMap(map) {
  const values = Object.values(map || {});
  return values.length ? Math.max(...values) : 0;
}

function decadeOf(year) {
  const y = Number(year);
  if (!y) return null;
  return `${Math.floor(y / 10) * 10}`;
}

function todayLocalDateString() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function dateToLocalDateString(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function daysBetween(a, b) {
  return Math.round((new Date(`${b}T00:00:00`) - new Date(`${a}T00:00:00`)) / 86400000);
}

// ----------------------------------------------------------------------------
// In-session badge cache. This is the piece that makes badge progress feel
// realtime without hammering Firestore: the earned-badge-ids set and the
// last-known stats for the signed-in user are kept in memory for the life
// of the app session (reset automatically when the signed-in uid changes,
// see ensureCacheFor). Firestore stays the source of truth; this just means
// the UI doesn't have to re-ask Firestore for something it was already
// told a moment ago by the activity that just happened.
// ----------------------------------------------------------------------------
let cache = null; // { userId, ready, earnedIds: Set, earnedAt: Map, levelById: Map, stats, progressByBadgeId: Map }

function ensureCacheFor(userId) {
  if (!cache || cache.userId !== userId) {
    cache = {
      userId, ready: false,
      earnedIds: new Set(), earnedAt: new Map(), levelById: new Map(),
      stats: null, progressByBadgeId: new Map(),
    };
  }
  return cache;
}

// One-time (per session, per user) read of the earned-badges subcollection.
// Every subsequent evaluation reuses this instead of re-reading it.
async function ensureEarnedIdsHydrated(userId) {
  const c = ensureCacheFor(userId);
  if (c.ready) return c;
  const earnedSnap = await getDocs(collection(db, 'users', userId, 'badges'));
  logOperation('read', 'users/badges', userId);
  // Just back from the background the SDK can answer from an empty cache.
  // Trusting that would count every badge as locked and write a wrong level.
  if (earnedSnap.metadata?.fromCache && earnedSnap.empty) throw new Error('Badges not synced yet');
  earnedSnap.docs.forEach((d) => {
    c.earnedIds.add(d.id);
    const data = d.data() || {};
    const earnedAt = data.earnedAt;
    c.earnedAt.set(d.id, earnedAt?.toDate ? earnedAt.toDate() : null);
    if (data.level != null) c.levelById.set(d.id, data.level);
  });
  c.ready = true;
  return c;
}

// Applies a purely-local delta to the cached stats (no Firestore read). Used
// by the record* functions that don't otherwise need to read the user doc,
// adding a read there just to keep the cache warm would defeat the point.
// Returns the updated stats, or null if there's nothing cached yet to
// update against (e.g. this is the very first activity of the session and
// nothing has hydrated the cache yet), callers treat null as "skip the
// immediate local notification, Firestore still has the correct data and
// the next full screen visit will reconcile."
function mutateCachedStats(userId, mutator) {
  const c = cache && cache.userId === userId ? cache : null;
  if (!c || !c.stats) return null;
  c.stats = mutator({ ...c.stats });
  return c.stats;
}

function buildStats(userData) {
  return {
    ...(userData.badgeStats || {}),
    friendCount: userData.friendCount || 0,
    joinedAt: userData.joinedAt || null,
    // Mirrored onto the user doc by the Duels Worker's cron job, see
    // data/badges.js's judge_of_the_arena badge for the full explanation.
    isJudgeOfTheArena: userData.isJudgeOfTheArena || false,
  };
}

// ----------------------------------------------------------------------------
// Badge-activity pub/sub, lets any screen surface "you made progress on a
// badge" without prop-drilling the result through nested components (e.g.
// ReviewCard, which is nested inside ContentDetailScreen, can trigger a
// toast that the top-level screen renders). Emitted only by
// evaluateBadgeProgress, i.e. the lightweight per-activity path, the
// screen-visit reconciliation path (checkAndAwardBadges) is consumed
// directly by its caller instead, so results aren't shown twice.
// ----------------------------------------------------------------------------
const badgeActivityListeners = new Set();

export function subscribeToBadgeActivity(callback) {
  badgeActivityListeners.add(callback);
  return () => badgeActivityListeners.delete(callback);
}

function emitBadgeActivity(result) {
  if (!result) return;
  if ((result.newlyUnlocked?.length || 0) === 0 && (result.upgraded?.length || 0) === 0 && (result.progressUpdates?.length || 0) === 0) return;
  badgeActivityListeners.forEach((cb) => {
    try { cb(result); } catch { /* a bad listener shouldn't break badge writes */ }
  });
}

async function persistNewlyUnlocked(userId, badges, c) {
  const batch = writeBatch(db);
  badges.forEach((b) => batch.set(doc(db, 'users', userId, 'badges', b.id), {
    earnedAt: serverTimestamp(),
    ...(b.progressive ? { level: b.level } : {}),
  }));
  try {
    await batch.commit();
    logOperation('write', 'users/badges', userId);
    badges.forEach((b) => { if (b.progressive) c.levelById.set(b.id, b.level); });
    Promise.all(badges.map((b) => incrementGlobalBadgeCount(b.id)))
      .catch((err) => captureException(err, { context: 'incrementGlobalBadgeCount', userId }));
  } catch {
    // Roll back the optimistic cache entries so the next evaluation (or a
    // profile visit's checkAndAwardBadges) retries the write instead of
    // silently believing an unlock that never landed.
    badges.forEach((b) => { c.earnedIds.delete(b.id); c.earnedAt.delete(b.id); c.levelById.delete(b.id); });
  }
}

// Progressive-badge level CHANGES on an already-unlocked badge, either
// direction. An increase is a distinct celebrated event (Badge Upgraded,
// see BadgeUpgradeModal); a decrease (the underlying stat dropped back
// below the current level's target, e.g. a rating or watchlist item that
// contributed to it got removed) is silent, no modal, just the number
// quietly correcting itself. Same doc either way: the level is updated in
// place, never a new doc per level.
async function persistLevelChange(userId, badgesWithNewLevel, c) {
  const batch = writeBatch(db);
  badgesWithNewLevel.forEach((b) => batch.set(doc(db, 'users', userId, 'badges', b.id), { level: b.level }, { merge: true }));
  try {
    await batch.commit();
    logOperation('write', 'users/badges', userId);
    badgesWithNewLevel.forEach((b) => c.levelById.set(b.id, b.level));
  } catch {
    // Leave the cache's levelById at its previous value, the next
    // evaluation will just see the same delta again and retry the write,
    // rather than silently believing a change that never landed.
  }
}

// Fully un-earns a badge, the underlying stat dropped back below the
// badge's (Level I, for a progressive family) threshold, e.g. the rating
// or watchlist item that had pushed it over the line got removed. Always
// silent: no modal, no "badge lost" toast, the badge just quietly goes
// back to locked (and hidden badges go back to showing "???", see
// maskIfHidden) the next time the Badges screen is opened.
async function persistRevocations(userId, revoked, c) {
  const batch = writeBatch(db);
  revoked.forEach((b) => batch.delete(doc(db, 'users', userId, 'badges', b.id)));
  try {
    await batch.commit();
    logOperation('write', 'users/badges', userId);
    revoked.forEach((b) => { c.earnedIds.delete(b.id); c.earnedAt.delete(b.id); c.levelById.delete(b.id); });
    Promise.all(revoked.map((b) => decrementGlobalBadgeCount(b.id)))
      .catch((err) => captureException(err, { context: 'decrementGlobalBadgeCount', userId }));
  } catch {
    // Leave the cache believing it's still earned, next evaluation will
    // see the same "should be revoked" condition again and retry, rather
    // than the UI showing "locked" for a badge Firestore still has as
    // earned.
  }
}

// Masks a hidden badge's identity until it's unlocked, used by every
// path that hands badge data to the UI. Never leaks name/description/
// rarity/requirement for a locked hidden badge; once unlocked, everything
// shows normally (handled by the caller just returning the real object).
function maskIfHidden(badgeWithState) {
  if (!badgeWithState.hidden || badgeWithState.unlocked) return badgeWithState;
  return {
    id: badgeWithState.id,
    hidden: true,
    category: 'hidden',
    unlocked: false,
    progress: 0,
    name: '???',
    description: 'Secret Achievement. Keep exploring Cinewood...',
    icon: 'HelpCircle',
    rarity: null,
  };
}

// Shared core for both evaluation paths below. Walks BADGES exactly once,
// classifying each into: a first-time unlock, a progressive level-up on an
// already-unlocked badge (a *distinct* event, see BadgeUpgradeModal), a
// silent downgrade/revocation (the underlying stat regressed, see
// recomputeAndPersistBadgeStats, which is what makes this correct: it's a
// full, honest recompute from the user's CURRENT ratings/watchlist, not an
// incremental guess, so "unlocked" here always means "still actually true
// right now"), or a plain progress update. `onlyAdvancing` controls
// whether "progress" means "since we last knew about it" (the noisy-
// notification-avoiding behavior the lightweight per-activity path wants)
// or "any not-yet-maxed badge" (what a full screen reconcile wants, to
// compute a near-miss). Mutates the cache as it goes; callers persist
// what it returns.
function classifyBadges(stats, c, { onlyAdvancing }) {
  const newlyUnlocked = [];
  const upgraded = [];
  const downgraded = [];
  const revoked = [];
  const progressUpdates = [];
  let nearMiss = null;

  for (const badge of BADGES) {
    const result = badge.evaluate(stats);
    const wasEarned = c.earnedIds.has(badge.id);
    const prevLevel = c.levelById.get(badge.id) || 0;
    const prevProgress = c.progressByBadgeId.get(badge.id) || 0;
    c.progressByBadgeId.set(badge.id, result.progress);

    const leveledUp = badge.progressive && result.unlocked && result.level > prevLevel;
    const leveledDown = badge.progressive && wasEarned && result.level < prevLevel;

    if (!wasEarned && result.unlocked) {
      // First time this badge (or, for a progressive family, its Level I)
      // has ever been reached, the existing unlock/celebration path.
      newlyUnlocked.push({ ...badge, ...result });
      c.earnedIds.add(badge.id);
      c.earnedAt.set(badge.id, new Date());
      if (badge.progressive) c.levelById.set(badge.id, result.level);
    } else if (wasEarned && leveledUp) {
      // Already unlocked, and the level just went up further, Badge
      // Upgraded, not a new unlock.
      upgraded.push({ ...badge, ...result, previousLevel: prevLevel });
      c.levelById.set(badge.id, result.level);
    } else if (wasEarned && leveledDown) {
      if (result.level <= 0) {
        // Dropped below even Level I, fully locked again.
        revoked.push({ ...badge, ...result });
      } else {
        downgraded.push({ ...badge, ...result, previousLevel: prevLevel });
      }
    } else if (wasEarned && !badge.progressive && !result.unlocked) {
      // A simple (non-progressive) badge that's no longer true, e.g. the
      // rating that had pushed a threshold-based badge over the line got
      // removed.
      revoked.push({ ...badge, ...result });
    } else if (!wasEarned && result.progress > 0 && result.progress < 1) {
      const advanced = onlyAdvancing ? result.progress > prevProgress : true;
      if (advanced) {
        const candidate = { ...badge, ...result };
        progressUpdates.push(candidate);
        if (!nearMiss || result.progress > nearMiss.progress) nearMiss = candidate;
      }
    }
  }

  return { newlyUnlocked, upgraded, downgraded, revoked, progressUpdates, nearMiss };
}

// Evaluates every badge against `stats` using only the in-memory cache (at
// most one Firestore read total, the first time it's called this session).
// This is the fast path called right after a record* function, no
// `getDoc`/`getDocs` on the hot path, so the resulting notification can
// appear the instant the activity's own write finishes instead of after a
// further round trip. Returns *every* badge whose progress moved forward
// since we last knew about it (not just the single closest one), so a
// single activity that touches multiple badges can surface all of them.
// `upgraded` (progressive level-ups on an already-unlocked badge) is
// always returned in full, it's inherently rare, so there's no
// equivalent "only if advanced" filter to apply to it.
export async function evaluateBadgeProgress(userId, stats) {
  if (!userId || !stats) return { newlyUnlocked: [], upgraded: [], downgraded: [], revoked: [], progressUpdates: [] };
  const c = await ensureEarnedIdsHydrated(userId);
  c.stats = stats;

  const { newlyUnlocked, upgraded, downgraded, revoked, progressUpdates } = classifyBadges(stats, c, { onlyAdvancing: true });

  if (newlyUnlocked.length > 0) {
    // Fire-and-forget: the caller already has everything it needs to show
    // the unlock celebration and progress toasts without waiting on this.
    persistNewlyUnlocked(userId, newlyUnlocked, c);
  }
  if (upgraded.length > 0) {
    persistLevelChange(userId, upgraded, c);
  }
  // Downgrades and revocations are always silent, persisted the same way,
  // just never handed to emitBadgeActivity below, so nothing in the UI
  // reacts to them beyond the badge quietly no longer showing as earned
  // next time the Badges screen (or anything else reading badge state) is
  // opened.
  if (downgraded.length > 0) {
    persistLevelChange(userId, downgraded, c);
  }
  if (revoked.length > 0) {
    persistRevocations(userId, revoked, c);
  }

  const outcome = { newlyUnlocked, upgraded, downgraded, revoked, progressUpdates };
  emitBadgeActivity(outcome);
  return outcome;
}

// Call right after a successful addRating. `contentGenres` and
// `wasFirstRatingOnContent`/`wasInWatchlist` are read by the caller from
// state it already has, before the write, avoids an extra read here.
// Returns the resulting full stats object (badgeStats + friendCount +
// joinedAt) computed locally from the same read this already had to do,
// so the caller can evaluate badges immediately with zero extra reads.
// v2 additions to the params object (all optional, omit whatever the
// caller doesn't have and that stat simply doesn't move this time):
//   director           , TMDb crew member with job "Director", if known
//   collectionId       , TMDb belongs_to_collection.id, if the title is
//                          part of one (see services/tmdb.js)
//   popularity, voteCount, releaseDate, TMDb metadata, for the
//                          deterministic Hidden Gem rule (see isObscureTitle)
//   communityAvgExcludingSelf, the content's average rating from every
//                          OTHER rater, computed by the caller from the
//                          content doc's denormalized ratingSum/ratingCount
//                          *before* this rating was added (no extra read)
//   communityRatingsCount, how many other ratings that average is over
export async function recordRatingAdded(userId, {
  contentId, stars, contentGenres, contentYear, wasFirstRatingOnContent, wasInWatchlist,
  director, collectionId, popularity, voteCount, releaseDate,
  communityAvgExcludingSelf, communityRatingsCount, runtimeMinutes, mediaType,
  // true when only some seasons of a show were rated. runtimeMinutes is then
  // the watch time of just those seasons, and the show does not yet count
  // toward the completed-title counters (leaderboard, movie/show split).
  isPartial = false,
}) {
  const ref = doc(db, 'users', userId);
  const today = todayLocalDateString();
  const hour = new Date().getHours();

  const snap = await getDoc(ref);
  const userData = snap.exists() ? snap.data() : {};
  const prevStats = userData.badgeStats || {};
  const lastDate = prevStats.lastRatingDate;
  let currentStreak = prevStats.currentStreak || 0;
  let sameDayCount = prevStats.sameDayCount || 0;
  let comebackDelta = 0;
  if (!lastDate) {
    currentStreak = 1;
    sameDayCount = 1;
  } else {
    const gap = daysBetween(lastDate, today);
    if (gap === 0) {
      currentStreak = currentStreak || 1;
      sameDayCount += 1;
    } else if (gap === 1) {
      currentStreak += 1;
      sameDayCount = 1;
    } else {
      currentStreak = 1;
      sameDayCount = 1;
      if (gap >= 30) comebackDelta = 1;
    }
  }
  const longestStreak = Math.max(prevStats.longestStreak || 0, currentStreak);
  const maxSameDayRatings = Math.max(prevStats.maxSameDayRatings || 0, sameDayCount);

  const isPerfect = stars === 10;
  const isHigh = stars >= 8;
  const isHorror = (contentGenres || []).includes('Horror');
  const isNightOwl = hour >= 0 && hour < 4;
  const isClassic = !!(contentYear && Number(contentYear) < 1980);

  // --- v2: decade / director / collection / obscurity / hot-take ---
  const decade = decadeOf(contentYear);
  const isObscure = isObscureTitle({ popularity, voteCount, releaseDate });

  const directorKey = director ? safeMapKey(director) : null;
  const prevDirectorCounts = prevStats.directorCounts || {};
  const newDirectorCount = directorKey ? (prevDirectorCounts[directorKey] || 0) + 1 : null;
  const prevCollectionCounts = prevStats.collectionCounts || {};
  const collectionKey = collectionId ? String(collectionId) : null;
  const newCollectionCount = collectionKey ? (prevCollectionCounts[collectionKey] || 0) + 1 : null;

  // Hot Take: needs a real community baseline (see HOT_TAKE_MIN_COMMUNITY_RATINGS)
  // before "this disagrees with the group" means anything.
  const isHotTake = !!(
    communityAvgExcludingSelf != null
    && (communityRatingsCount || 0) >= HOT_TAKE_MIN_COMMUNITY_RATINGS
    && Math.abs(stars - communityAvgExcludingSelf) >= HOT_TAKE_MIN_GAP
  );

  // Rolling 7-day window for Movie Marathoner, bounded array, trimmed to
  // the last 20 timestamps so the doc never grows unbounded.
  const nowMs = Date.now();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
  const recentTimestamps = [...(prevStats.recentRatingTimestamps || []), nowMs]
    .filter((t) => nowMs - t <= sevenDaysMs)
    .slice(-20);
  const max7DayRatings = Math.max(prevStats.max7DayRatings || 0, recentTimestamps.length);

  // Active-day / weekend-day counters piggyback on the streak gap
  // calculation above instead of a separate read, `gap` isn't in scope
  // here (it's local to the streak branch), so re-derive "is this a new
  // active day" the same way: no lastRatingDate yet, or it wasn't today.
  const isNewActiveDay = !lastDate || lastDate !== today;
  const dayOfWeek = new Date().getDay(); // 0 = Sun, 6 = Sat
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
  const weekendKey = isWeekend ? today : null; // one increment per calendar day is enough distinctness
  const isNewWeekendDay = isWeekend && prevStats.lastWeekendKey !== weekendKey;

  const updates = {
    'badgeStats.ratingsCount': increment(1),
    'badgeStats.ratingSum': increment(stars),
    'badgeStats.currentStreak': currentStreak,
    'badgeStats.longestStreak': longestStreak,
    'badgeStats.lastRatingDate': today,
    'badgeStats.sameDayCount': sameDayCount,
    'badgeStats.maxSameDayRatings': maxSameDayRatings,
  };
  if (isPerfect) updates['badgeStats.perfectScores'] = increment(1);
  if (isHigh) updates['badgeStats.highRatings'] = increment(1);
  if (isHorror) updates['badgeStats.horrorRatings'] = increment(1);
  if (contentGenres?.length) updates['badgeStats.genresRated'] = arrayUnion(...contentGenres);
  if (wasFirstRatingOnContent) updates['badgeStats.firstToRateCount'] = increment(1);
  if (wasInWatchlist) updates['badgeStats.watchlistConversions'] = increment(1);
  if (isNightOwl) updates['badgeStats.nightOwlRatings'] = increment(1);
  if (comebackDelta) updates['badgeStats.comebacks'] = increment(comebackDelta);
  if (isClassic) updates['badgeStats.classicRatings'] = increment(1);

  // --- v2 writes ---
  if (decade) updates['badgeStats.decadesRated'] = arrayUnion(decade);
  if (isObscure) updates['badgeStats.obscureRatingsCount'] = increment(1);
  if (isHotTake) updates['badgeStats.hotTakeCount'] = increment(1);
  if (directorKey) {
    updates[`badgeStats.directorCounts.${directorKey}`] = newDirectorCount;
    updates['badgeStats.directorMaxCount'] = Math.max(prevStats.directorMaxCount || 0, newDirectorCount);
  }
  if (collectionKey) {
    updates[`badgeStats.collectionCounts.${collectionKey}`] = newCollectionCount;
    updates['badgeStats.collectionMaxCount'] = Math.max(prevStats.collectionMaxCount || 0, newCollectionCount);
  }
  updates['badgeStats.recentRatingTimestamps'] = recentTimestamps;
  updates['badgeStats.max7DayRatings'] = max7DayRatings;
  if (isNewActiveDay) updates['badgeStats.activeDaysCount'] = increment(1);
  if (isNewWeekendDay) {
    updates['badgeStats.weekendDaysCount'] = increment(1);
    updates['badgeStats.lastWeekendKey'] = weekendKey;
  }
  // Denormalized running total for the Leaderboard's "Hours Watched"
  // category (see services/leaderboard.js), there's no separate
  // "watched" event distinct from rating one in this app's model, so a
  // rating is what credits runtime here too. Omitted (not zero-added)
  // when the caller couldn't supply it, see CfinderResultCard's
  // quick-rate call site, which already accepts this kind of graceful
  // metadata gap.
  if (runtimeMinutes) updates['badgeStats.totalRuntimeMinutes'] = increment(runtimeMinutes);
  // Same reasoning, split by type, the Leaderboard's "Movies Watched" and
  // "Shows Watched" are separate categories (services/leaderboard.js),
  // matching the movieCount/tvCount split ProfileScreen's "Your Taste"
  // card already computes for the viewer's own ratings; this just gives a
  // global-rankable version of the same split.
  if (!isPartial) {
    if (mediaType === 'tv') updates['badgeStats.showsRatedCount'] = increment(1);
    else updates['badgeStats.moviesRatedCount'] = increment(1);
  }
  // Titles that are fully rated, the number the leaderboard ranks. Users
  // from before this counter existed get it seeded from their rating count
  // (every older rating is a complete one) instead of an increment from
  // zero, which would have dropped them to 1.
  const hadCompletedCount = prevStats.completedRatingsCount !== undefined;
  const completedBase = hadCompletedCount ? (prevStats.completedRatingsCount || 0) : (prevStats.ratingsCount || 0);
  const completedNow = completedBase + (isPartial ? 0 : 1);
  if (!hadCompletedCount) updates['badgeStats.completedRatingsCount'] = completedNow;
  else if (!isPartial) updates['badgeStats.completedRatingsCount'] = increment(1);

  // Activity XP (see computeRatingActivityXP in data/badges.js), a top-
  // level field, not under badgeStats, since it's a second independent
  // XP source rather than a badge-progress counter. leaderboardStats.xp
  // (the Leaderboard's "Cinephile Level" field, and the same field
  // getQuickLevelInfo reads for Home's fast path below) is kept in
  // lockstep with an atomic increment right here, every rating that
  // lands updates it immediately, rather than only whenever the Badges/
  // Profile screen next happens to fully recompute it. `level` is set
  // (not incremented, it's not cumulative) from the best-known total at
  // the moment of this write; a rare race with a concurrent rating could
  // leave it a beat stale, which self-heals the next time either screen
  // does a full recompute, so it's not worth a transaction for.
  const ratingXP = computeRatingActivityXP({ mediaType, runtimeMinutes });
  const priorTotalXP = userData.leaderboardStats?.xp || 0;
  updates['activityXP'] = increment(ratingXP);
  if (contentId) updates[`activityXpByContent.${contentId}`] = ratingXP;
  updates['leaderboardStats.xp'] = increment(ratingXP);
  updates['leaderboardStats.level'] = computeLevelInfo(priorTotalXP + ratingXP).level;

  await updateDoc(ref, updates);
  logOperation('update', 'users/badgeStats', userId);

  // Exactly which flags this rating tripped, handed back so the caller
  // can store it verbatim on the rating doc (see addRating's `badgeMeta`
  // param) and hand it back unchanged to recordRatingRemoved later. Doing
  // it this way means "remove a rating" never has to re-derive facts like
  // the clock hour it was rated at, or whether it was really the first
  // rating on the title, those can't be reconstructed from current state
  // after the fact, only captured once, at the moment they're true.
  const badgeMeta = {
    isPerfect, isHigh, isHorror, isNightOwl, isClassic,
    wasFirstToRate: !!wasFirstRatingOnContent, wasInWatchlist: !!wasInWatchlist,
    isObscure, isHotTake,
    directorKey, collectionKey,
  };

  const newBadgeStats = {
    ...prevStats,
    ratingsCount: (prevStats.ratingsCount || 0) + 1,
    ratingSum: (prevStats.ratingSum || 0) + stars,
    currentStreak, longestStreak, lastRatingDate: today, sameDayCount, maxSameDayRatings,
    perfectScores: (prevStats.perfectScores || 0) + (isPerfect ? 1 : 0),
    highRatings: (prevStats.highRatings || 0) + (isHigh ? 1 : 0),
    horrorRatings: (prevStats.horrorRatings || 0) + (isHorror ? 1 : 0),
    genresRated: Array.from(new Set([...(prevStats.genresRated || []), ...(contentGenres || [])])),
    firstToRateCount: (prevStats.firstToRateCount || 0) + (wasFirstRatingOnContent ? 1 : 0),
    watchlistConversions: (prevStats.watchlistConversions || 0) + (wasInWatchlist ? 1 : 0),
    nightOwlRatings: (prevStats.nightOwlRatings || 0) + (isNightOwl ? 1 : 0),
    comebacks: (prevStats.comebacks || 0) + comebackDelta,
    classicRatings: (prevStats.classicRatings || 0) + (isClassic ? 1 : 0),
    decadesRated: decade ? Array.from(new Set([...(prevStats.decadesRated || []), decade])) : prevStats.decadesRated,
    obscureRatingsCount: (prevStats.obscureRatingsCount || 0) + (isObscure ? 1 : 0),
    hotTakeCount: (prevStats.hotTakeCount || 0) + (isHotTake ? 1 : 0),
    directorCounts: directorKey ? { ...prevDirectorCounts, [directorKey]: newDirectorCount } : prevDirectorCounts,
    directorMaxCount: directorKey ? Math.max(prevStats.directorMaxCount || 0, newDirectorCount) : (prevStats.directorMaxCount || 0),
    collectionCounts: collectionKey ? { ...prevCollectionCounts, [collectionKey]: newCollectionCount } : prevCollectionCounts,
    collectionMaxCount: collectionKey ? Math.max(prevStats.collectionMaxCount || 0, newCollectionCount) : (prevStats.collectionMaxCount || 0),
    totalRuntimeMinutes: (prevStats.totalRuntimeMinutes || 0) + (runtimeMinutes || 0),
    completedRatingsCount: completedNow,
    recentRatingTimestamps: recentTimestamps,
    max7DayRatings,
    activeDaysCount: (prevStats.activeDaysCount || 0) + (isNewActiveDay ? 1 : 0),
    weekendDaysCount: (prevStats.weekendDaysCount || 0) + (isNewWeekendDay ? 1 : 0),
    lastWeekendKey: isNewWeekendDay ? weekendKey : prevStats.lastWeekendKey,
  };
  const newStats = { ...newBadgeStats, friendCount: userData.friendCount || 0, joinedAt: userData.joinedAt || null };
  // Reconcile the cache with this authoritative read rather than an
  // optimistic guess, since we already paid for the read.
  ensureCacheFor(userId).stats = newStats;
  // _badgeMeta is transient (not a real badgeStats field, never persisted
  // to the user doc), every badge's evaluate() only reads specific known
  // keys off `stats`, so this extra key along for the ride is harmless.
  return { ...newStats, _badgeMeta: badgeMeta };
}

// Call whenever a rating's review text transitions from empty→written or
// written→cleared (ReviewCard's save), not on every edit of an already-
// written review, a badge for "wrote 20 reviews" should count reviews,
// not keystrokes. Returns the updated cached stats (or null, see
// mutateCachedStats) so the caller can immediately check for progress on
// Critic's Eye without any extra read.
export async function recordReviewToggled(userId, nowHasReview) {
  const ref = doc(db, 'users', userId);
  const delta = nowHasReview ? 1 : -1;
  await updateDoc(ref, { 'badgeStats.reviewsWritten': increment(delta) });
  logOperation('update', 'users/badgeStats', userId);
  return mutateCachedStats(userId, (s) => ({
    ...s,
    reviewsWritten: Math.max(0, (s.reviewsWritten || 0) + delta),
  }));
}

// Full, honest replay of a user's rating history into every derivable
// badgeStats field, shared by recomputeAndPersistBadgeStats (see below;
// the "remove a rating" flow) below. Chronological, so streak/same-day/
// comeback/active-day/weekend-day/7-day-window fields come out exactly as
// if recordRatingAdded had been called for each of these ratings, in
// order, and never for the one that's now gone.
function computeStatsFromRatingHistory(ratingPairs, userData) {
  const dated = ratingPairs
    .map((p) => {
      const jsDate = p.rating?.createdAt?.toDate ? p.rating.createdAt.toDate() : (p.rating?.createdAt ? new Date(p.rating.createdAt) : null);
      return jsDate ? { ...p, jsDate, dateStr: dateToLocalDateString(jsDate) } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.jsDate - b.jsDate);

  let ratingsCount = 0, ratingSum = 0, perfectScores = 0, highRatings = 0, horrorRatings = 0;
  let classicRatings = 0, reviewsWritten = 0, nightOwlRatings = 0;
  let firstToRateCount = 0, watchlistConversions = 0;
  let obscureRatingsCount = 0, hotTakeCount = 0, predictionsTotal = 0, predictionsCorrect = 0;
  const genresRated = new Set();
  const decadesRated = new Set();
  const directorCounts = {};
  const collectionCounts = {};

  let currentStreak = 0, longestStreak = 0, sameDayCount = 0, maxSameDayRatings = 0, comebacks = 0;
  let activeDaysCount = 0, weekendDaysCount = 0, lastWeekendKey = null;
  let recentRatingTimestamps = [];
  let max7DayRatings = 0;
  let lastDateStr = null;
  let totalRuntimeMinutes = 0;
  let moviesRatedCount = 0, showsRatedCount = 0, completedRatingsCount = 0;
  let activityXP = 0;
  const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

  for (const { content, rating, jsDate, dateStr } of dated) {
    const stars = rating.stars || 0;
    ratingsCount += 1;
    ratingSum += stars;
    // A per-season rating only accounts for the seasons actually rated,
    // and only counts as a finished show (or movie) once none of the
    // seasons it started with are left unrated.
    const countedMinutes = countedRuntimeMinutes(rating, content?.runtimeMinutes);
    totalRuntimeMinutes += countedMinutes;
    if (!isPartialRating(rating)) {
      completedRatingsCount += 1;
      if (content?.mediaType === 'tv') showsRatedCount += 1; else moviesRatedCount += 1;
    }
    // Re-derived from scratch here too, same as totalRuntimeMinutes above
    // (this is what makes a deleted rating's XP actually come back out
    // (recordRatingRemoved delegates to this full recompute) instead of
    // recordRatingAdded's increment being the only thing that ever
    // touches it.
    activityXP += computeRatingActivityXP({ mediaType: content?.mediaType, runtimeMinutes: countedMinutes });
    if (stars === 10) perfectScores += 1;
    if (stars >= 8) highRatings += 1;
    if (rating.review && rating.review.trim().length > 0) reviewsWritten += 1;
    (content?.genres || []).forEach((g) => genresRated.add(g));
    if ((content?.genres || []).includes('Horror')) horrorRatings += 1;
    if (content?.year && Number(content.year) < 1980) classicRatings += 1;
    const d = decadeOf(content?.year);
    if (d) decadesRated.add(d);

    const hour = jsDate.getHours();
    if (hour >= 0 && hour < 4) nightOwlRatings += 1;

    if ((content?.popularity != null || content?.voteCount != null)
        && isObscureTitle({ popularity: content.popularity, voteCount: content.voteCount, releaseDate: content.releaseDate })) {
      obscureRatingsCount += 1;
    }
    if (content?.director) {
      const key = safeMapKey(content.director);
      directorCounts[key] = (directorCounts[key] || 0) + 1;
    }
    if (content?.collectionId) {
      const key = String(content.collectionId);
      collectionCounts[key] = (collectionCounts[key] || 0) + 1;
    }

    // Point-in-time facts only recoverable from what addRating captured on
    // the rating itself at creation (see its `badgeMeta` field), can't be
    // re-derived from current state (whether it was really the first
    // rating on the title, whether the community average disagreed with
    // this one AT THE TIME, whether it was on the watchlist yet).
    if (rating.badgeMeta?.wasFirstToRate) firstToRateCount += 1;
    if (rating.badgeMeta?.wasInWatchlist) watchlistConversions += 1;
    if (rating.badgeMeta?.isHotTake) hotTakeCount += 1;
    if (rating.predictedStars != null) {
      predictionsTotal += 1;
      if (rating.predictionCorrect) predictionsCorrect += 1;
    }

    if (!lastDateStr) {
      currentStreak = 1;
      sameDayCount = 1;
      activeDaysCount += 1;
    } else {
      const gap = daysBetween(lastDateStr, dateStr);
      if (gap === 0) {
        sameDayCount += 1;
      } else {
        activeDaysCount += 1;
        if (gap === 1) currentStreak += 1;
        else {
          currentStreak = 1;
          if (gap >= 30) comebacks += 1;
        }
        sameDayCount = 1;
      }
    }
    longestStreak = Math.max(longestStreak, currentStreak);
    maxSameDayRatings = Math.max(maxSameDayRatings, sameDayCount);

    const dow = jsDate.getDay();
    if ((dow === 0 || dow === 6) && lastWeekendKey !== dateStr) {
      weekendDaysCount += 1;
      lastWeekendKey = dateStr;
    }

    recentRatingTimestamps = [...recentRatingTimestamps, jsDate.getTime()]
      .filter((t) => jsDate.getTime() - t <= SEVEN_DAYS_MS)
      .slice(-20);
    max7DayRatings = Math.max(max7DayRatings, recentRatingTimestamps.length);

    lastDateStr = dateStr;
  }

  const today = todayLocalDateString();
  const gapToToday = lastDateStr ? daysBetween(lastDateStr, today) : null;
  if (gapToToday === null || gapToToday > 1) currentStreak = 0;

  return {
    ratingsCount, ratingSum, perfectScores, highRatings, horrorRatings,
    classicRatings, reviewsWritten, nightOwlRatings,
    genresRated: Array.from(genresRated),
    decadesRated: Array.from(decadesRated),
    obscureRatingsCount, hotTakeCount,
    directorCounts, directorMaxCount: maxOfMap(directorCounts),
    collectionCounts, collectionMaxCount: maxOfMap(collectionCounts),
    firstToRateCount, watchlistConversions,
    predictionsTotal, predictionsCorrect,
    currentStreak, longestStreak, lastRatingDate: lastDateStr,
    sameDayCount, maxSameDayRatings, comebacks,
    activeDaysCount, weekendDaysCount, lastWeekendKey,
    recentRatingTimestamps, max7DayRatings,
    totalRuntimeMinutes, moviesRatedCount, showsRatedCount, completedRatingsCount,
    activityXP,
  };
}

// Call from the "remove my rating" flow (and, via a lighter wrapper, the
// "remove from watchlist" flow) instead of trying to hand-decrement each
// affected stat. A rating being removed can touch a dozen-plus counters at
// once, and a second, separately-maintained "undo" code path for that is
// exactly what silently drifted out of sync with the add path before,
// this makes drift structurally impossible by not maintaining two
// parallel sets of deltas at all: it just re-derives the truth from
// what's actually left.
//
// Every badge this touches gets to correctly re-lock (or step a
// progressive badge back a level) via classifyBadges the next time
// evaluateBadgeProgress/checkAndAwardBadges runs against the result,
// always silently, never a "badge lost" modal.
//
// Still NOT recomputed here, genuinely independent of "which ratings
// currently exist": ratingEditCount/bigRatingChangeCount (historical
// *edit* events, not tied to whether the rating survives), and the
// friend-recommendation/compatibility/prediction-aggregate stats
// (successfulRecommendationCount, distinctRecommendedFriends,
// bestSharedRatingsCount, bestTasteMatchPercent), none of those describe
// "your current ratings," they describe distinct things that already
// happened and stay true regardless.
export async function recomputeAndPersistBadgeStats(userId, { brokenCollectionId, removed } = {}) {
  const ref = doc(db, 'users', userId);
  const [userSnap, ratingPairsAll, watchlist] = await Promise.all([
    getDoc(ref),
    getUserRatings(userId),
    getWatchlist(userId),
  ]);
  if (!userSnap.exists()) return null;
  logOperation('read', 'users', userId);
  const userData = userSnap.data();
  const prevStats = userData.badgeStats || {};
  // Fully-private ("No one") ratings never count toward badge stats, see
  // addRating/editRating in services/db.js for the same rule applied to
  // the content doc's public average.
  const ratingPairs = ratingPairsAll.filter((p) => p.rating?.visibility !== 'none');

  // activityXP pulled out of the spread below, it's a top-level user-doc
  // field (see recordRatingAdded), not a badgeStats counter, so it gets
  // written alongside badgeStats rather than nested inside it.
  const { activityXP: recomputedActivityXP, ...recomputed } = computeStatsFromRatingHistory(ratingPairs, userData);

  // Removing any one required title necessarily breaks a completion, no
  // need to re-fetch the collection from TMDb to know that. And with zero
  // ratings left at all (e.g. a full library clear), nothing can still be
  // "complete."
  const franchiseCompletions = recomputed.ratingsCount === 0
    ? []
    : brokenCollectionId
      ? (prevStats.franchiseCompletions || []).filter((id) => id !== String(brokenCollectionId))
      : (prevStats.franchiseCompletions || []);

  const newBadgeStats = {
    ...recomputed,
    watchlistSize: watchlist.length,
    franchiseCompletions,
    ratingEditCount: prevStats.ratingEditCount || 0,
    bigRatingChangeCount: prevStats.bigRatingChangeCount || 0,
    successfulRecommendationCount: prevStats.successfulRecommendationCount || 0,
    distinctRecommendedFriends: prevStats.distinctRecommendedFriends || [],
    bestSharedRatingsCount: prevStats.bestSharedRatingsCount || 0,
    bestTasteMatchPercent: prevStats.bestTasteMatchPercent || 0,
  };

  // activityXP delta, how much just came back out (or, in the backfill
  // case, in) versus what was there before. Applied straight to
  // leaderboardStats.xp/level below so a deleted rating's XP actually
  // disappears from Home's fast-path total and the Leaderboard
  // immediately, the same way recordRatingAdded adds it in immediately,
  // rather than leaving those fields stale until the next full
  // getBadgeShelfData run. Doesn't require re-evaluating every badge
  // (the expensive part getBadgeShelfData does): badge-XP is untouched
  // by a rating's removal-or-not in this calculation, only the
  // activity-XP component moves, so only that delta needs applying.
  const priorActivityXP = userData.activityXP || 0;
  // XP only goes down when a rating is removed, and then by exactly what that
  // title awarded. Every other recompute can raise it, never lower it.
  const restoring = userData.activityXpFormulaVersion !== ACTIVITY_XP_FORMULA_VERSION;
  const awarded = userData.activityXpByContent || {};
  // One-time repair: each surviving rating counts for at least the flat
  // amount it may have been given before its runtime was known.
  const restored = !restoring ? {} : Object.fromEntries(ratingPairs.map(({ content, rating }) => [content.id, Math.max(
    computeRatingActivityXP({ mediaType: content?.mediaType, runtimeMinutes: countedRuntimeMinutes(rating, content?.runtimeMinutes) }),
    computeRatingActivityXP({ mediaType: content?.mediaType }),
  )]));
  const historyXP = !restoring ? recomputedActivityXP : Object.values(restored).reduce((a, b) => a + b, 0);
  const removedXP = removed ? (awarded[removed.contentId] ?? removed.fallbackXP) : 0;
  const nextActivityXP = removed
    ? Math.max(0, priorActivityXP - removedXP)
    : Math.max(priorActivityXP, historyXP);
  const activityXPDelta = nextActivityXP - priorActivityXP;
  const priorTotalXP = userData.leaderboardStats?.xp || 0;
  const newTotalXP = Math.max(0, priorTotalXP + activityXPDelta);

  // A whole-map REPLACE of badgeStats specifically (not a deep merge),
  // the entire point of a full recompute is that stale entries (a
  // director who no longer has any surviving ratings, say) actually
  // disappear rather than lingering at a stale value. merge:true still
  // means every OTHER top-level field on the user doc (username,
  // friendCount, featuredBadgeIds, ...) is left completely untouched.
  // activityXP is likewise a full REPLACE (not increment), same
  // reasoning, re-derived from whatever ratings actually survived.
  await setDoc(ref, {
    badgeStats: newBadgeStats,
    activityXP: nextActivityXP,
    ...(restoring ? { activityXpByContent: restored } : {}),
    ...(removed ? { activityXpByContent: { ...restored, [removed.contentId]: deleteField() } } : {}),
    // Every full recompute re-derives activityXP from computeRatingActivityXP
    // as it exists RIGHT NOW, so whatever just got written is, by
    // definition, on the current formula. Stamping the version here is
    // what makes ensureActivityXpMigrated below a one-time thing per user
    // rather than a recompute on every single load.
    activityXpFormulaVersion: ACTIVITY_XP_FORMULA_VERSION,
    ...(activityXPDelta !== 0 ? {
      leaderboardStats: {
        badgeCount: userData.leaderboardStats?.badgeCount || 0,
        xp: newTotalXP,
        level: computeLevelInfo(newTotalXP).level,
      },
    } : {}),
  }, { merge: true });
  logOperation('write', 'users/badgeStats', userId);

  const newStats = { ...newBadgeStats, friendCount: userData.friendCount || 0, joinedAt: userData.joinedAt || null };
  ensureCacheFor(userId).stats = newStats;
  return newStats;
}

// Call from the "remove my rating" flow, thin wrapper so the caller
// doesn't need to know this is now a full recompute rather than a delta;
// `badgeMeta` (from the deleted rating doc) is only used for its
// `collectionKey`, to check whether a franchise completion just broke.
export async function recordRatingRemoved(userId, { badgeMeta, contentId, rating, content } = {}) {
  // A fully private rating never earned XP, so removing it takes none.
  const fallbackXP = rating?.visibility === 'none' ? 0 : computeRatingActivityXP({
    mediaType: content?.mediaType,
    runtimeMinutes: countedRuntimeMinutes(rating, content?.runtimeMinutes),
  });
  return recomputeAndPersistBadgeStats(userId, {
    brokenCollectionId: badgeMeta?.collectionKey,
    removed: contentId ? { contentId, fallbackXP } : undefined,
  });
}

// Call after adding/removing a watchlist item, watchlistSize itself is
// already incremented/decremented directly in db.js's addToWatchlist/
// removeFromWatchlist (a plain counter, no derivation needed), but
// Watchlist Hoarder still needs a chance to react: level up (or show
// progress) on the way up, silently step back down a level (or fully
// re-lock) on the way down. Cheap: mutates whatever's already cached
// rather than a fresh full read, since nothing else about badge stats
// changed.
// Call after adding/removing a watchlist item (delta: +1 or -1),
// watchlistSize itself is already incremented/decremented directly in
// db.js's addToWatchlist/removeFromWatchlist (a plain counter, no
// derivation needed), but Watchlist Hoarder still needs a chance to
// react: level up (or show progress) on the way up, silently step back
// down a level (or fully re-lock) on the way down.
export async function recordWatchlistSizeChanged(userId, delta) {
  const stats = mutateCachedStats(userId, (s) => ({ ...s, watchlistSize: Math.max(0, (s.watchlistSize || 0) + delta) }));
  if (stats) return evaluateBadgeProgress(userId, stats);
  // Nothing cached yet this session (e.g. straight from a cold start),
  // fall back to a full fresh-read reconcile so a revocation still lands
  // right away instead of waiting for the next screen that happens to
  // call checkAndAwardBadges.
  return checkAndAwardBadges(userId);
}

// Call from the "edit my rating" flow with the old and new star values.
export async function recordRatingEdited(userId, { oldStars, newStars }) {
  if (oldStars === newStars) return null;
  const ref = doc(db, 'users', userId);
  const updates = { 'badgeStats.ratingSum': increment(newStars - oldStars) };
  const perfectDelta = (newStars === 10 ? 1 : 0) - (oldStars === 10 ? 1 : 0);
  const highDelta = (newStars >= 8 ? 1 : 0) - (oldStars >= 8 ? 1 : 0);
  if (perfectDelta) updates['badgeStats.perfectScores'] = increment(perfectDelta);
  if (highDelta) updates['badgeStats.highRatings'] = increment(highDelta);
  // Changed My Mind: any edit, first time. Second Opinion: a *dramatic*
  // change (3+ stars), a distinct, harder-to-earn signal from the same
  // underlying action, since the app has one rating per title (edited, not
  // re-added), rather than a separate literal "rewatch" event.
  updates['badgeStats.ratingEditCount'] = increment(1);
  const isBigChange = Math.abs(newStars - oldStars) >= 3;
  if (isBigChange) updates['badgeStats.bigRatingChangeCount'] = increment(1);
  await updateDoc(ref, updates);
  logOperation('update', 'users/badgeStats', userId);
  return mutateCachedStats(userId, (s) => ({
    ...s,
    ratingSum: (s.ratingSum || 0) + (newStars - oldStars),
    perfectScores: Math.max(0, (s.perfectScores || 0) + perfectDelta),
    highRatings: Math.max(0, (s.highRatings || 0) + highDelta),
    ratingEditCount: (s.ratingEditCount || 0) + 1,
    bigRatingChangeCount: (s.bigRatingChangeCount || 0) + (isBigChange ? 1 : 0),
  }));
}

// Call after a per-season rating that already existed gets more seasons
// rated (or a season changed). Unlike recordRatingAdded it never touches the
// titles-rated count, because the title was already counted when it was first
// rated. What it moves instead:
//   - watch hours and activity XP, only by the seasons newly rated
//   - the star total and the perfect/high counters, by however far the
//     show's average moved
//   - the completed-title counters, once, on the save that finishes the show
//   - the "changed my mind" counters, only if an already rated season was
//     actually changed (rating more seasons is not changing your mind)
export async function recordSeasonRatingProgress(userId, {
  contentId,
  oldStars, newStars, oldCountedMinutes, addedMinutes, mediaType = 'tv',
  wasPartial, isPartialNow, editedExisting,
}) {
  const ref = doc(db, 'users', userId);
  const updates = {};
  let perfectDelta = 0;
  let highDelta = 0;
  if (newStars !== oldStars) {
    updates['badgeStats.ratingSum'] = increment(newStars - oldStars);
    perfectDelta = (newStars === 10 ? 1 : 0) - (oldStars === 10 ? 1 : 0);
    highDelta = (newStars >= 8 ? 1 : 0) - (oldStars >= 8 ? 1 : 0);
    if (perfectDelta) updates['badgeStats.perfectScores'] = increment(perfectDelta);
    if (highDelta) updates['badgeStats.highRatings'] = increment(highDelta);
  }
  let isBigChange = false;
  if (editedExisting) {
    updates['badgeStats.ratingEditCount'] = increment(1);
    isBigChange = Math.abs(newStars - oldStars) >= 3;
    if (isBigChange) updates['badgeStats.bigRatingChangeCount'] = increment(1);
  }
  if (addedMinutes > 0) {
    updates['badgeStats.totalRuntimeMinutes'] = increment(addedMinutes);
    // XP is rounded per rating, so the delta is the difference between the
    // rating's XP after and before rather than a rounding of the addition.
    const xpDelta = computeRatingActivityXP({ mediaType, runtimeMinutes: oldCountedMinutes + addedMinutes })
      - computeRatingActivityXP({ mediaType, runtimeMinutes: oldCountedMinutes });
    if (xpDelta !== 0) {
      updates['activityXP'] = increment(xpDelta);
      if (contentId) updates[`activityXpByContent.${contentId}`] = increment(xpDelta);
      updates['leaderboardStats.xp'] = increment(xpDelta);
    }
  }
  // Keep the stored level in step with the XP that was just added (the same
  // thing recordRatingAdded does), instead of waiting for the next recompute.
  if (updates['leaderboardStats.xp']) {
    const snap = await getDoc(ref);
    const priorXp = snap.exists() ? (snap.data().leaderboardStats?.xp || 0) : 0;
    const xpDelta = computeRatingActivityXP({ mediaType, runtimeMinutes: oldCountedMinutes + addedMinutes })
      - computeRatingActivityXP({ mediaType, runtimeMinutes: oldCountedMinutes });
    updates['leaderboardStats.level'] = computeLevelInfo(priorXp + xpDelta).level;
  }
  const justCompleted = !!wasPartial && !isPartialNow;
  if (justCompleted) {
    updates['badgeStats.completedRatingsCount'] = increment(1);
    if (mediaType === 'tv') updates['badgeStats.showsRatedCount'] = increment(1);
    else updates['badgeStats.moviesRatedCount'] = increment(1);
  }
  if (Object.keys(updates).length === 0) return null;
  await updateDoc(ref, updates);
  logOperation('update', 'users/badgeStats', userId);
  return mutateCachedStats(userId, (s) => ({
    ...s,
    ratingSum: (s.ratingSum || 0) + (newStars - oldStars),
    perfectScores: Math.max(0, (s.perfectScores || 0) + perfectDelta),
    highRatings: Math.max(0, (s.highRatings || 0) + highDelta),
    ratingEditCount: (s.ratingEditCount || 0) + (editedExisting ? 1 : 0),
    bigRatingChangeCount: (s.bigRatingChangeCount || 0) + (isBigChange ? 1 : 0),
    totalRuntimeMinutes: (s.totalRuntimeMinutes || 0) + (addedMinutes > 0 ? addedMinutes : 0),
    completedRatingsCount: (s.completedRatingsCount || 0) + (justCompleted ? 1 : 0),
    showsRatedCount: (s.showsRatedCount || 0) + (justCompleted && mediaType === 'tv' ? 1 : 0),
  }));
}

// Fire-and-forget from ContentDetailScreen right after a rating on a title
// that has a TMDb collectionId, checks whether the user has now rated
// EVERY title TMDb lists in that collection. Deliberately NOT part of
// recordRatingAdded's hot path: it needs a full read of the user's rating
// history plus a (cached) TMDb collection lookup, which is only worth
// paying for when the title just rated actually belongs to a collection at
// all, not on every single rating.
export async function checkAndRecordFranchiseCompletion(userId, collectionId, getCollectionMovieIds) {
  if (!collectionId) return false;
  const snap = await getDoc(doc(db, 'users', userId));
  const prevCompletions = snap.exists() ? (snap.data().badgeStats?.franchiseCompletions || []) : [];
  const key = String(collectionId);
  if (prevCompletions.includes(key)) return false; // already recorded

  const [collectionMovieIds, ratingPairs] = await Promise.all([
    getCollectionMovieIds(collectionId),
    getUserRatings(userId),
  ]);
  if (!collectionMovieIds?.length) return false;

  const ratedTmdbIds = new Set(ratingPairs.map((p) => p.content?.tmdbId).filter(Boolean));
  const complete = collectionMovieIds.every((id) => ratedTmdbIds.has(id));
  if (!complete) return false;

  await updateDoc(doc(db, 'users', userId), { 'badgeStats.franchiseCompletions': arrayUnion(key) });
  logOperation('update', 'users/badgeStats', userId);
  mutateCachedStats(userId, (s) => ({
    ...s,
    franchiseCompletions: Array.from(new Set([...(s.franchiseCompletions || []), key])),
  }));
  return true;
}

// ----------------------------------------------------------------------------
// Predictions (Movie Psychic), services/predictions.js stores the actual
// prediction doc and does the ±1-star comparison; this just records the
// resulting hit/miss into badgeStats, the same "cheap incremental counter"
// pattern as everything else here.
// ----------------------------------------------------------------------------
export async function recordPredictionResult(userId, isCorrect) {
  const updates = { 'badgeStats.predictionsTotal': increment(1) };
  if (isCorrect) updates['badgeStats.predictionsCorrect'] = increment(1);
  await updateDoc(doc(db, 'users', userId), updates);
  logOperation('update', 'users/badgeStats', userId);
  return mutateCachedStats(userId, (s) => ({
    ...s,
    predictionsTotal: (s.predictionsTotal || 0) + 1,
    predictionsCorrect: (s.predictionsCorrect || 0) + (isCorrect ? 1 : 0),
  }));
}

// ----------------------------------------------------------------------------
// ----------------------------------------------------------------------------
// Cinewood Cfinder, Cfinder Curious/Regular fire off the same
// evaluateBadgeProgress path as everything else via mutateCachedStats, so
// an unlock can surface right after a search the same way any other badge
// does. "Took the Pick" is intentionally scoped narrower, see
// components/CfinderResultCard.js's comment on why it only credits the
// inline quick-rate action, not "opened detail, then rated normally."
// ----------------------------------------------------------------------------
export async function recordCfinderUse(userId) {
  await updateDoc(doc(db, 'users', userId), { 'badgeStats.cfinderUsesTotal': increment(1) });
  logOperation('update', 'users/badgeStats', userId);
  return mutateCachedStats(userId, (s) => ({ ...s, cfinderUsesTotal: (s.cfinderUsesTotal || 0) + 1 }));
}

export async function recordCfinderFollowThrough(userId) {
  await updateDoc(doc(db, 'users', userId), { 'badgeStats.cfinderFollowThroughCount': increment(1) });
  logOperation('update', 'users/badgeStats', userId);
  return mutateCachedStats(userId, (s) => ({ ...s, cfinderFollowThroughCount: (s.cfinderFollowThroughCount || 0) + 1 }));
}

// ----------------------------------------------------------------------------
// Social badges fed by services/friendRecommendations.js and
// services/compatibility.js.
// ----------------------------------------------------------------------------

// Called by the RECIPIENT's client when they respond "I will" to a
// recommendation, the write targets the SENDER's stats, not the caller's
// own. This mirrors the existing acceptFriendRequest pattern elsewhere in
// the app (also a recipient-initiated write into another user's doc), so
// it relies on the same Firestore rules shape rather than introducing a
// new cross-user write pattern.
export async function recordSuccessfulRecommendation(senderId, recipientId) {
  await updateDoc(doc(db, 'users', senderId), {
    'badgeStats.successfulRecommendationCount': increment(1),
    'badgeStats.distinctRecommendedFriends': arrayUnion(recipientId),
  });
  logOperation('update', 'users/badgeStats', senderId);
}

// Called from CompatibilityScreen after it computes a taste-compatibility
// result for the CURRENT viewer + a friend, never scans both users'
// full histories on a normal profile load (see compatibility.js), only
// when the viewer actually opens that friend's compatibility view.
export async function recordCompatibilityBadgeProgress(userId, { sharedRatingsCount, tasteMatchPercent }) {
  const ref = doc(db, 'users', userId);
  const snap = await getDoc(ref);
  const prev = snap.exists() ? (snap.data().badgeStats || {}) : {};
  const updates = {};
  if ((sharedRatingsCount || 0) > (prev.bestSharedRatingsCount || 0)) {
    updates['badgeStats.bestSharedRatingsCount'] = sharedRatingsCount;
  }
  if ((tasteMatchPercent || 0) > (prev.bestTasteMatchPercent || 0)) {
    updates['badgeStats.bestTasteMatchPercent'] = tasteMatchPercent;
  }
  if (Object.keys(updates).length === 0) return null;
  await updateDoc(ref, updates);
  logOperation('update', 'users/badgeStats', userId);
  return mutateCachedStats(userId, (s) => ({
    ...s,
    bestSharedRatingsCount: Math.max(s.bestSharedRatingsCount || 0, sharedRatingsCount || 0),
    bestTasteMatchPercent: Math.max(s.bestTasteMatchPercent || 0, tasteMatchPercent || 0),
  }));
}

// ----------------------------------------------------------------------------
// Backfill, every stat above is maintained incrementally going forward,
// but that's useless for a user who already had 40 ratings, a full
// watchlist, and 8 friends *before* this feature existed. This does a
// one-time full recompute from their actual history (ratings + watchlist)
// so existing accounts don't have to earn everything over again. Guarded
// by `badgeStatsBackfilled` so it only ever runs once per user, and it's
// cheap to call defensively, it no-ops immediately if already done.
// ----------------------------------------------------------------------------
// prefetchedSnap: an already-fetched users/{userId} doc snapshot, when the
// caller has one (both call sites below do), skips this function's own
// redundant getDoc on the exact same document, which used to mean every
// single Badges-screen open (and every checkAndAwardBadges call) paid for
// two reads of the same doc back to back instead of one.
export async function backfillBadgeStatsIfNeeded(userId, prefetchedSnap = null) {
  const ref = doc(db, 'users', userId);
  const snap = prefetchedSnap || await getDoc(ref);
  if (!snap.exists()) return false;
  const userData = snap.data();
  const schemaVersion = userData.badgeStatsSchemaVersion || (userData.badgeStatsBackfilled ? 1 : 0);

  if (schemaVersion >= BADGE_STATS_SCHEMA_VERSION) return false;

  if (schemaVersion >= 1) {
    // Already ran the v1 backfill previously, only the new v2 stat that
    // CAN be honestly derived from data v1 already read (decadesRated,
    // from each rated title's release year) needs catching up. Everything
    // else v2 introduced (countries, directors, collections, obscurity,
    // hot takes, predictions, recommendations, compatibility) has no
    // reliable historical source without expensive per-title TMDb
    // re-fetches, so per the "never fabricate historical achievements"
    // rule those simply start counting from today, same as a new user.
    const ratingPairs = await getUserRatings(userId);
    const decadesRated = new Set(userData.badgeStats?.decadesRated || []);
    ratingPairs.forEach((p) => {
      const d = decadeOf(p.content?.year);
      if (d) decadesRated.add(d);
    });
    await setDoc(ref, {
      badgeStats: { decadesRated: Array.from(decadesRated) },
      badgeStatsSchemaVersion: BADGE_STATS_SCHEMA_VERSION,
    }, { merge: true });
    logOperation('write', 'users/badgeStats', userId);
    return true;
  }

  const [ratingPairs, watchlist] = await Promise.all([
    getUserRatings(userId),
    getWatchlist(userId),
  ]);

  const dated = ratingPairs
    .map((p) => {
      const ts = p.rating.createdAt;
      const jsDate = ts?.toDate ? ts.toDate() : (ts ? new Date(ts) : null);
      return jsDate ? { ...p, jsDate, dateStr: dateToLocalDateString(jsDate) } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.jsDate - b.jsDate);

  let ratingsCount = 0, ratingSum = 0, perfectScores = 0, highRatings = 0, horrorRatings = 0;
  let classicRatings = 0, reviewsWritten = 0;
  const genresRated = new Set();
  const decadesRated = new Set();

  let currentStreak = 0, longestStreak = 0, sameDayCount = 0, maxSameDayRatings = 0, comebacks = 0;
  let lastDateStr = null;

  for (const { content, rating, dateStr } of dated) {
    ratingsCount += 1;
    ratingSum += rating.stars || 0;
    if (rating.stars === 10) perfectScores += 1;
    if (rating.stars >= 8) highRatings += 1;
    if (rating.review && rating.review.trim().length > 0) reviewsWritten += 1;
    (content?.genres || []).forEach((g) => genresRated.add(g));
    if ((content?.genres || []).includes('Horror')) horrorRatings += 1;
    if (content?.year && Number(content.year) < 1980) classicRatings += 1;
    const d = decadeOf(content?.year);
    if (d) decadesRated.add(d);

    if (!lastDateStr) {
      currentStreak = 1;
      sameDayCount = 1;
    } else {
      const gap = daysBetween(lastDateStr, dateStr);
      if (gap === 0) {
        sameDayCount += 1;
      } else if (gap === 1) {
        currentStreak += 1;
        sameDayCount = 1;
      } else {
        currentStreak = 1;
        sameDayCount = 1;
        if (gap >= 30) comebacks += 1;
      }
    }
    longestStreak = Math.max(longestStreak, currentStreak);
    maxSameDayRatings = Math.max(maxSameDayRatings, sameDayCount);
    lastDateStr = dateStr;
  }

  // Streak is only "current" if it reaches up to today/yesterday, a
  // backfilled user who hasn't rated anything in 3 months shouldn't show
  // an active streak just because they had one once.
  const today = todayLocalDateString();
  const gapToToday = lastDateStr ? daysBetween(lastDateStr, today) : null;
  if (gapToToday === null || gapToToday > 1) currentStreak = 0;

  const badgeStats = {
    ratingsCount, ratingSum, perfectScores, highRatings, horrorRatings,
    classicRatings, reviewsWritten,
    genresRated: Array.from(genresRated),
    decadesRated: Array.from(decadesRated),
    watchlistSize: watchlist.length,
    currentStreak, longestStreak, lastRatingDate: lastDateStr,
    sameDayCount, maxSameDayRatings, comebacks,
    // Can't be reconstructed honestly from history, these only start
    // counting from the moment this feature shipped, same as any brand
    // new user. Left unset (evaluate() treats missing as 0).
    // watchlistConversions, firstToRateCount,
    // directorCounts/Max, collectionCounts/Max, franchiseCompletions,
    // obscureRatingsCount, hotTakeCount, ratingEditCount,
    // bigRatingChangeCount, predictions*, recommendation*, bestShared*
  };

  await setDoc(ref, {
    badgeStats,
    badgeStatsBackfilled: true, // kept for back-compat with any old reads of this flag
    badgeStatsSchemaVersion: BADGE_STATS_SCHEMA_VERSION,
  }, { merge: true });
  logOperation('write', 'users/badgeStats', userId);
  return true;
}

// Harsh Critic needs every friend's average rating, cheap as a one-off
// (reads N public profile docs, N = friend count) but wasteful to redo
// after every single rating, so this is only called from the Profile
// screen, not the rating flow.
async function computeIsHarshCritic(userId, myAvg, myCount) {
  if (myCount < 10) return false;
  const friendsSnap = await getDocs(collection(db, 'users', userId, 'friends'));
  logOperation('read', 'users/friends', userId);
  if (friendsSnap.empty) return false;

  let lower = 0;
  await Promise.all(friendsSnap.docs.map(async (f) => {
    const profSnap = await getDoc(doc(db, 'users', f.id));
    const stats = profSnap.exists() ? (profSnap.data().badgeStats || {}) : {};
    const count = stats.ratingsCount || 0;
    if (count < 10) return; // not a fair comparison yet
    const avg = (stats.ratingSum || 0) / count;
    if (myAvg < avg) lower += 1;
  }));
  logOperation('read', 'users', userId);
  return lower === friendsSnap.size; // strictly lower than every comparable friend
}

// ----------------------------------------------------------------------------
// IMDb import badge backfill, deliberately paced, not a technical
// necessity. The actual recompute below is fast (a handful of reads + one
// or two writes, same recomputeAndPersistBadgeStats/checkAndAwardBadges
// every other "remove a rating" flow already uses), the 10-minute window
// is a UX choice: a person who just imported a 300-title IMDb history
// shouldn't immediately get hit with a wall of unlock modals the moment
// they land in the app. They get to explore first; badges "settle" a
// little while later, revealed as one summary instead of a barrage.
//
//   users/{uid}.importJob = {
//     status: 'processing' | 'ready',
//     startedAt: number (ms),        // when this import's window opened
//     readyAt: number (ms),          // startedAt + 10 minutes, earliest
//                                     // the UI is allowed to reveal results
//     computedAt: Timestamp | null,  // when the recompute itself finished
//                                     // (almost always well before readyAt)
//     summaryShown: boolean,
//     newlyUnlockedCount, upgradedCount,
//   }
//
// Every field the badges themselves need (users/{uid}/badges/{id} docs,
// badgeStats) is written for real, immediately, by the recompute below,
// nothing is faked or delayed at the data layer. Only the DISPLAY layer
// (BadgesScreen, BadgeShelf) checks isImportBadgeWindowPending and shows a
// "come back in a bit" placeholder instead of the (already-correct) badge
// state until the window elapses. A second import just resets the window
// and reruns the same full recompute, since it's a full, honest replay
// from current data (not incremental deltas), re-running it after a
// second import naturally picks up whatever new titles that import added
// without any separate "diff the new titles" logic being needed.
// ----------------------------------------------------------------------------
export const IMPORT_BADGE_WINDOW_MS = 10 * 60 * 1000;

// Call right after a successful IMDb import (services/imdbImport.js),
// opens (or re-opens, for a second/later import) the pacing window, then
// kicks off the actual recompute. The recompute is awaited here so the
// caller can be confident it's genuinely in flight, but it's meant to be
// called fire-and-forget from the import screen (via
// InteractionManager.runAfterInteractions), nothing about it blocks the
// "Import complete" screen from showing immediately.
export async function startImportBadgeWindow(userId) {
  const now = Date.now();
  await setDoc(doc(db, 'users', userId), {
    importJob: {
      status: 'processing',
      startedAt: now,
      readyAt: now + IMPORT_BADGE_WINDOW_MS,
      computedAt: null,
      summaryShown: false,
      newlyUnlockedCount: 0,
      upgradedCount: 0,
    },
  }, { merge: true }); // intentional whole-map replace, a fresh window each import
  logOperation('write', 'users', userId);
  return runImportBadgeBackfill(userId);
}

// The actual computation, a full recompute (same one "remove a rating"
// uses) followed by a full badge reconcile, run silently: checkAndAwardBadges
// itself never calls emitBadgeActivity (only evaluateBadgeProgress does),
// so this can't trigger an unlock modal no matter when it happens to
// finish relative to the 10-minute window. Exported separately from
// startImportBadgeWindow so it can also be retried safely (e.g. the app
// was closed before it finished), it's a pure function of "whatever's in
// Firestore right now," so simply calling it again is always correct,
// never double-counts, and never needs to resume from a partial state.
export async function runImportBadgeBackfill(userId) {
  const stats = await recomputeAndPersistBadgeStats(userId)
    .catch((err) => { captureException(err, { context: 'recomputeAndPersistBadgeStats (import)', userId }); return null; });
  if (!stats) return;
  const { newlyUnlocked, upgraded } = await checkAndAwardBadges(userId)
    .catch((err) => { captureException(err, { context: 'checkAndAwardBadges (import)', userId }); return { newlyUnlocked: [], upgraded: [] }; });
  await updateDoc(doc(db, 'users', userId), {
    'importJob.computedAt': serverTimestamp(),
    'importJob.newlyUnlockedCount': newlyUnlocked.length,
    'importJob.upgradedCount': upgraded.length,
  }).catch((err) => captureException(err, { context: 'importJob.computedAt update', userId }));
  logOperation('update', 'users', userId);
}

// Read from BadgesScreen/BadgeShelf to decide whether to show the real
// badge state or the "still working on it" placeholder. `pending` is only
// ever true while BOTH the recompute hasn't finished yet AND the 10-minute
// window hasn't elapsed, whichever takes longer. In the overwhelmingly
// common case (recompute finishes in seconds), the window itself is what's
// actually being waited on, exactly as intended.
export async function getImportJobStatus(userId) {
  const snap = await getDoc(doc(db, 'users', userId));
  logOperation('read', 'users', userId);
  const job = snap.exists() ? snap.data().importJob : null;
  if (!job || job.status === 'ready') return { pending: false, job };
  const readyAt = typeof job.readyAt === 'number' ? job.readyAt : 0;
  const computed = !!job.computedAt;
  const windowElapsed = Date.now() >= readyAt;
  const isReady = computed && windowElapsed;
  return { pending: !isReady, job, isReady };
}

// Call once, the first time the ready state is actually shown to the user
// (see BadgesScreen), flips status to 'ready' and marks the one-time
// summary as shown, so it never re-appears on a later visit.
export async function markImportSummaryShown(userId) {
  await updateDoc(doc(db, 'users', userId), {
    'importJob.status': 'ready',
    'importJob.summaryShown': true,
  }).catch((err) => captureException(err, { context: 'markImportSummaryShown (can cause the one-time summary to keep re-appearing)', userId }));
}

// Full reconcile, meant to be called once per screen visit (Profile), not
// per activity, reads the user doc fresh (so it also picks up things that
// changed outside the local session, e.g. friend accepted on another
// device) but reuses the cached earned-badge-ids instead of re-reading the
// badges subcollection if it's already hydrated this session. Returns
// { newlyUnlocked, nearMiss }, the single closest not-yet-unlocked badge,
// which is what the Profile screen's own toast has always shown.
export async function checkAndAwardBadges(userId, { includeHarshCritic = false } = {}) {
  if (!userId) return { newlyUnlocked: [], upgraded: [], nearMiss: null };

  const userRef = doc(db, 'users', userId);
  let userSnap = await getDoc(userRef);
  logOperation('read', 'users', userId);
  if (!userSnap.exists()) return { newlyUnlocked: [], upgraded: [], nearMiss: null };
  // One doc, shared, see backfillBadgeStatsIfNeeded's prefetchedSnap note.
  // It only actually writes anything for an account's one-time backfill
  // (everyone else is already past that schema version and this is a
  // pure no-op check against the snap already in hand), re-fetch only in
  // that rare case so this reflects what backfill just wrote, instead of
  // building on the stale pre-backfill snapshot.
  // A half-loaded cached doc (no XP fields) must never be used or written back.
  if (userSnap.metadata?.fromCache && !userSnap.data()?.leaderboardStats) throw new Error('Profile not synced yet');
  const didBackfill = await backfillBadgeStatsIfNeeded(userId, userSnap).catch(() => false);
  if (didBackfill) {
    userSnap = await getDoc(userRef);
    logOperation('read', 'users', userId);
  }
  const userData = userSnap.data();
  const stats = buildStats(userData);

  if (includeHarshCritic) {
    const myCount = stats.ratingsCount || 0;
    const myAvg = myCount > 0 ? (stats.ratingSum || 0) / myCount : 0;
    stats.isHarshCritic = await computeIsHarshCritic(userId, myAvg, myCount);
  }

  const c = await ensureEarnedIdsHydrated(userId);
  c.stats = stats;

  const { newlyUnlocked, upgraded, downgraded, revoked, nearMiss } = classifyBadges(stats, c, { onlyAdvancing: false });

  if (newlyUnlocked.length > 0) await persistNewlyUnlocked(userId, newlyUnlocked, c);
  if (upgraded.length > 0) await persistLevelChange(userId, upgraded, c);
  // Silent, see evaluateBadgeProgress's identical comment. Every full
  // reconcile (Profile screen visit, etc.) is also a chance to catch a
  // revocation that happened somewhere the fast path didn't cover.
  if (downgraded.length > 0) await persistLevelChange(userId, downgraded, c);
  if (revoked.length > 0) await persistRevocations(userId, revoked, c);

  return { newlyUnlocked, upgraded, nearMiss };
}

// One-time migration onto the v2 "1 hour watched = 1 XP" activity-XP
// formula (see computeRatingActivityXP in data/badges.js). Every existing
// user's activityXP was earned under the old flat-base + per-hour formula;
// the moment their data is touched here after the new formula ships, it
// gets fully recounted from their whole rating history instead of keeping
// whatever number they'd already accumulated, recomputeAndPersistBadgeStats
// already re-derives activityXP (and the leaderboardStats.xp/level built
// from it) from scratch, so running it once IS the recount. Self only,
// same reasoning as the leaderboardStats-sync permission fix above: this
// writes to userId's own doc, which only they're allowed to do. Runs at
// most once per user, recomputeAndPersistBadgeStats stamps
// activityXpFormulaVersion the moment it completes, so every call after
// the first is a one-field check, not another recompute.
async function ensureActivityXpMigrated(userId, userData) {
  if (userId !== auth.currentUser?.uid) return userData;
  if (userData.activityXpFormulaVersion === ACTIVITY_XP_FORMULA_VERSION) return userData;
  await recomputeAndPersistBadgeStats(userId).catch((err) => captureException(err, { context: 'activityXp migration', userId }));
  const freshSnap = await getDoc(doc(db, 'users', userId)).catch(() => null);
  logOperation('read', 'users', userId);
  return freshSnap?.exists() ? freshSnap.data() : userData;
}

// Reads current stats + earned badges, returning every badge definition
// annotated with its current unlock/progress state, what BadgeShelf renders.
export async function getBadgeShelfData(userId) {
  const userRef = doc(db, 'users', userId);
  let userSnap = await getDoc(userRef);
  logOperation('read', 'users', userId);
  // One doc, shared, see backfillBadgeStatsIfNeeded's prefetchedSnap note
  // (same re-fetch-only-if-it-actually-wrote reasoning as checkAndAwardBadges above).
  // A half-loaded cached doc (no XP fields) must never be used or written back.
  if (userSnap.metadata?.fromCache && !userSnap.data()?.leaderboardStats) throw new Error('Profile not synced yet');
  const didBackfill = await backfillBadgeStatsIfNeeded(userId, userSnap).catch(() => false);
  if (didBackfill) {
    userSnap = await getDoc(userRef);
    logOperation('read', 'users', userId);
  }
  let userData = userSnap.exists() ? userSnap.data() : {};
  userData = await ensureActivityXpMigrated(userId, userData);
  const stats = buildStats(userData);
  const featuredBadgeIds = userData.featuredBadgeIds || [];

  const c = await ensureEarnedIdsHydrated(userId);
  c.stats = stats;

  const all = BADGES.map((badge) => {
    const result = badge.evaluate(stats);
    c.progressByBadgeId.set(badge.id, result.progress);
    const withState = {
      ...badge,
      ...result, // for progressive badges: level, maxLevel, isMaxed, levelLabel, nextTarget, nextLevelLabel, nextUnlocks, currentValue
      unlocked: c.earnedIds.has(badge.id),
      earnedAt: c.earnedAt.get(badge.id) || null,
    };
    return maskIfHidden(withState);
  });

  // Two independent XP sources added together, badgeXP from milestones
  // (computeXP, above), activityXP from the day-to-day habit of rating
  // itself (computeRatingActivityXP, kept incrementally fresh by
  // recordRatingAdded, see there, and recomputeAndPersistBadgeStats for
  // how it's re-derived on removal/backfill). userData is already in
  // hand from the read above, so this costs nothing extra.
  const badgeXP = computeXP(all);
  const activityXP = userData.activityXP || 0;
  const xp = badgeXP + activityXP;
  const levelInfo = computeLevelInfo(xp);
  const unlockedCount = all.filter((b) => b.unlocked).length;

  // Denormalized for the Leaderboard's "Badge Count" and "Cinephile
  // Level" categories (see services/leaderboard.js), AND for
  // getQuickLevelInfo below, Home's fast path reads leaderboardStats.xp
  // directly instead of paying for this whole function, so this write is
  // what keeps that number accurate every time someone actually visits
  // the full Badges/Profile screen. Best-effort and fire-and-forget:
  // this screen's own render never waits on it, and a stale leaderboard
  // value just means "hasn't opened Badges/Profile since it last
  // changed" (mitigated in between by recordRatingAdded's own live
  // increment to the same field), not a correctness bug.
  // This write is only ever allowed by Firestore's rules for your OWN
  // user doc, but getBadgeShelfData runs for whoever's profile is being
  // looked at, self or a friend. Viewing a friend's profile was calling
  // this with their userId while YOU are the signed-in caller, which
  // Firestore correctly rejects as a permission error (seen as a
  // "leaderboardStats sync" errorReporting entry). The computation above
  // is still fine to run for anyone (it's just reading data to display
  // their badges), only the write-back optimization needs to be "my own
  // doc only."
  if (userId === auth.currentUser?.uid) {
    setDoc(userRef, { leaderboardStats: { badgeCount: unlockedCount, level: levelInfo.level, xp } }, { merge: true })
      .catch((err) => captureException(err, { context: 'leaderboardStats sync', userId }));
  }

  return {
    all,
    featuredBadgeIds,
    hasReorderedFeaturedBadges: !!userData.hasReorderedFeaturedBadges,
    xp,
    badgeXP,
    activityXP,
    levelInfo,
    unlockedCount,
    totalCount: BADGES.length,
    collectionPercent: BADGES.length ? Math.round((unlockedCount / BADGES.length) * 100) : 0,
  };
}

// Fast path for the Home screen's level card, one small user-doc read,
// nothing else. No badges subcollection read (ensureEarnedIdsHydrated),
// no backfillBadgeStatsIfNeeded check, no evaluating every badge in the
// catalog, all of which getBadgeShelfData above needs because the
// actual Badges screen has to show exact per-badge progress, but Home's
// card only ever shows a level, an XP bar, and a badge count. Reads the
// same leaderboardStats.xp total getBadgeShelfData keeps fresh on every
// Profile/Badges visit and recordRatingAdded bumps live on every rating,
// so this is "as fresh as the last rating or the last full badge-shelf
// visit" rather than a live recompute, the right trade for a summary
// card, not the screen where badge-by-badge accuracy actually matters.
// Forces a server round-trip rather than plain getDoc()'s local-cache-first
// read. Home calls this on every focus (see HomeScreen's useFocusEffect),
// and a plain getDoc() right after navigating back could resolve from a
// not-yet-invalidated cache entry, reading leaderboardStats.xp as 0/
// missing for a beat even though the real doc already has it, which is
// exactly the "Level 1, 0 XP, corrects itself if you refresh again" bug.
// Falls back to the normal cache-aware getDoc() if there's no network
// (getDocFromServer throws outright when offline), so this never breaks
// the offline case, it just stops trusting a maybe-stale cache when online.
async function getUserDocFreshest(userId) {
  try {
    return await getDocFromServer(doc(db, 'users', userId));
  } catch {
    return getDoc(doc(db, 'users', userId));
  }
}

export async function getQuickLevelInfo(userId) {
  const userSnap = await getUserDocFreshest(userId);
  logOperation('read', 'users', userId);
  // A cached copy can be partial or stale. Throwing keeps the last shown level.
  if (userSnap.metadata?.fromCache) throw new Error('Level not synced yet');
  let userData = userSnap.exists() ? userSnap.data() : {};
  userData = await ensureActivityXpMigrated(userId, userData);
  const xp = userData.leaderboardStats?.xp || 0;
  return {
    levelInfo: computeLevelInfo(xp),
    unlockedCount: userData.leaderboardStats?.badgeCount || 0,
    totalCount: BADGES.length,
  };
}

// ----------------------------------------------------------------------------
// Legacy data refresh, for accounts whose ratings/watchlist were rated
// before collectionId/director/runtime/tmdbRating/keywords existed on
// content docs, so badges like Franchise Fanatic and Director's Cut (and
// the tag-based taste profile, see services/tasteProfile.js) look empty
// even though they've rated plenty. Eligibility is a plain date check
// against the account's own real signup date (joinedAt, Firebase Auth's
// creationTime, set for every account regardless of when it signed up, see
// ensureUserProfile in db.js), not an admin-set Firestore flag, anyone
// whose account predates this feature gets it permanently, with no manual
// per-account allowlisting needed. Matches the same cutoff ProfileScreen
// uses to decide whether to even show the icon.
//
// Re-runnable any number of times, nothing here gets consumed after a
// run, so an eligible account can re-sync as new titles get rated/
// watchlisted.
//
// Filters on `collectionId === undefined` specifically, the field is only
// ever absent before the very first fetch, so this only catches titles
// that genuinely predate this data existing at all.
// ----------------------------------------------------------------------------
const LEGACY_REFRESH_CUTOFF = new Date('2026-08-25T00:00:00Z');

export async function refreshLegacyBadgeData(userId, { onProgress } = {}) {
  const userRef = doc(db, 'users', userId);
  const userSnap = await getDoc(userRef);
  logOperation('read', 'users', userId);
  if (!userSnap.exists()) throw new Error('Profile not found.');
  const userData = userSnap.data();
  const joined = userData.joinedAt ? new Date(userData.joinedAt) : null;
  if (!joined || joined >= LEGACY_REFRESH_CUTOFF) throw new Error('Not eligible for this.');

  const [ratingPairs, watchlist] = await Promise.all([getUserRatings(userId), getWatchlist(userId)]);

  // Dedupe: the same title can appear in both ratings and watchlist.
  const byId = new Map();
  ratingPairs.forEach(({ content }) => { if (content) byId.set(content.id, content); });
  watchlist.forEach((w) => { if (w.contentId && !byId.has(w.contentId)) byId.set(w.contentId, w); });

  // Catch two independent gaps: the original v2 metadata (collectionId
  // etc.) never having been fetched at all, OR keywords specifically
  // missing on a title that otherwise already has that metadata (keywords
  // is a newer addition, see ContentDetailScreen's lazy backfill for the
  // same split reasoning).
  const missing = [...byId.values()].filter(
    (c) => c.tmdbId && (c.collectionId === undefined || !c.keywords?.length)
  );

  let updated = 0;
  const CONCURRENCY = 5; // same batch size ProfileScreen's own runtime backfill uses
  for (let i = 0; i < missing.length; i += CONCURRENCY) {
    const slice = missing.slice(i, i + CONCURRENCY);
    await Promise.all(
      slice.map(async (c) => {
        try {
          const d = await getTMDbDetails(c.tmdbId, c.mediaType || 'movie');
          if (!d) return;
          const writes = [];
          if (!c.runtimeMinutes && d.runtimeMinutes) writes.push(updateContentRuntime(c.id, d.runtimeMinutes));
          if (c.tmdbRating == null && d.tmdbRating != null) writes.push(updateContentTmdbRating(c.id, d.tmdbRating));
          writes.push(updateContentTmdbMeta(c.id, {
            collectionId: d.collectionId,
            collectionName: d.collectionName,
            popularity: d.popularity,
            voteCount: d.tmdbVotes,
            releaseDate: d.releaseDate,
            director: d.director,
            keywords: d.keywords,
          }));
          await Promise.all(writes);
          updated += 1;
        } catch {
          // One title failing (deleted from TMDb, network blip) shouldn't
          // abort the rest of the batch, it just stays un-backfilled and
          // can be picked up later by ContentDetailScreen's own lazy path.
        }
      })
    );
    onProgress?.({ scanned: Math.min(i + CONCURRENCY, missing.length), total: missing.length });
  }

  // Rebuild badgeStats from the now-complete content docs, this is the
  // same function rating removal already uses to recompute from scratch,
  // so it's exercised, not new-and-risky.
  await recomputeAndPersistBadgeStats(userId);

  await updateDoc(userRef, { legacyRefreshUsedAt: serverTimestamp() });
  logOperation('update', 'users', userId);

  return { titlesScanned: missing.length, titlesUpdated: updated };
}

// Persists which badges show on the Profile screen before "See all".
// Silently caps at MAX_FEATURED_BADGES and drops anything not unlocked,
// featuring a locked badge would just show the same lock icon your
// full shelf already shows, so it's not a meaningful choice to allow.
export async function setFeaturedBadges(userId, badgeIds) {
  const capped = badgeIds.slice(0, MAX_FEATURED_BADGES);
  await setDoc(doc(db, 'users', userId), { featuredBadgeIds: capped }, { merge: true });
  logOperation('update', 'users', userId);
}

// One-time, per-account (not per-device): the "Hold and drag to reorder"
// hint under the featured badge row disappears for good the first time
// someone actually reorders a badge, see BadgeShelf's handleDragEnd,
// which only calls this when the drag genuinely changed the order (not
// just any tap/press). Stored on the user doc, same as featuredBadgeIds
// above, so a reinstall or a new device doesn't bring the hint back.
export async function markFeaturedBadgesReordered(userId) {
  await setDoc(doc(db, 'users', userId), { hasReorderedFeaturedBadges: true }, { merge: true });
  logOperation('update', 'users', userId);
}

// ----------------------------------------------------------------------------
// Rarity stats, "unlocked by 12% of Cinewood users". `badgeMeta/{badgeId}`
// holds a running count of everyone who's ever earned that badge, bumped
// once per badge per user right after checkAndAwardBadges writes it.
// `meta/totalUsers` (bumped once per new account in db.js ensureUserProfile)
// gives the denominator without needing a live COUNT query.
// ----------------------------------------------------------------------------
async function incrementGlobalBadgeCount(badgeId) {
  await setDoc(doc(db, 'badgeMeta', badgeId), { unlockedCount: increment(1) }, { merge: true });
  logOperation('update', 'badgeMeta', badgeId);
}

// Symmetric counterpart for silent revocation (see classifyBadges), floor
// at 0 isn't enforced here since `increment(-1)` on a counter that's
// already correctly tracking real unlock/revoke pairs should never go
// negative in practice, but a stray negative would just self-correct on
// the next real unlock either way.
async function decrementGlobalBadgeCount(badgeId) {
  await setDoc(doc(db, 'badgeMeta', badgeId), { unlockedCount: increment(-1) }, { merge: true });
  logOperation('update', 'badgeMeta', badgeId);
}

export async function getBadgeRarityStats(badgeId) {
  const [metaSnap, totalSnap] = await Promise.all([
    getDoc(doc(db, 'badgeMeta', badgeId)),
    getDoc(doc(db, 'meta', 'totalUsers')),
  ]);
  logOperation('read', 'badgeMeta', badgeId);
  logOperation('read', 'meta', 'totalUsers');
  const unlockedCount = metaSnap.exists() ? (metaSnap.data().unlockedCount || 0) : 0;
  let totalUsers = totalSnap.exists() ? (totalSnap.data().count || 0) : 0;

  // One-time real seed: ensureUserProfile only increments this for
  // genuinely *new* signups, so anyone who had an account before this
  // feature shipped was never counted. If the counter doc doesn't exist
  // yet at all, do a real count once (Firestore's server-side count
  // aggregation, cheap, one read regardless of collection size) so the
  // denominator isn't quietly wrong for the life of the app.
  if (!totalSnap.exists()) {
    try {
      const countSnap = await getCountFromServer(collection(db, 'users'));
      totalUsers = countSnap.data().count;
      await setDoc(doc(db, 'meta', 'totalUsers'), { count: totalUsers }, { merge: true });
      logOperation('write', 'meta', 'totalUsers');
    } catch {
      // Fine, next call will just try again rather than showing a wrong number.
    }
  }

  const percent = totalUsers > 0 ? Math.round((unlockedCount / totalUsers) * 100) : null;
  return { unlockedCount, totalUsers, percent };
}

// "Your squad", which of the current user's friends have this specific
// badge. Only fetched when someone opens a badge's detail sheet, not as
// part of the regular shelf load (N reads, same cost pattern as Harsh Critic).
export async function getSquadBadgeStatus(userId, badgeId) {
  const friendsSnap = await getDocs(collection(db, 'users', userId, 'friends'));
  logOperation('read', 'users/friends', userId);
  if (friendsSnap.empty) return [];

  const results = await Promise.all(friendsSnap.docs.map(async (f) => {
    const [profSnap, badgeSnap] = await Promise.all([
      getDoc(doc(db, 'users', f.id)),
      getDoc(doc(db, 'users', f.id, 'badges', badgeId)),
    ]);
    return {
      userId: f.id,
      name: profSnap.exists() ? (profSnap.data().name || 'Someone') : 'Someone',
      unlocked: badgeSnap.exists(),
    };
  }));
  logOperation('read', 'users', userId);
  return results.sort((a, b) => (b.unlocked ? 1 : 0) - (a.unlocked ? 1 : 0));
}
