// ----------------------------------------------------------------------------
// Badge catalog v2
//
// Every badge now has two independent tags:
//   - category: 'visible' | 'hidden' | 'milestone' | 'social' | 'special'
//     (what KIND of badge it is / where it shows up in the Badges screen
//     filters)
//   - rarity: 'common' | 'rare' | 'epic' | 'legendary'
//     (unchanged meaning — drives BadgeMedallion's visual tier)
// `hidden: true` badges don't reveal their name/description/requirement
// until unlocked (see BadgesScreen / BadgeDetailSheet) — category 'hidden'
// and the `hidden` flag are set together for every such badge.
//
// PROGRESSIVE BADGES
// -------------------
// A progressive badge is ONE badge record that levels up as the user
// crosses each threshold ("Watchlist Hoarder I -> II -> III..."), instead
// of N separate badges. Shape:
//
//   {
//     id, name, category, hidden, icon, progressive: true,
//     description,                 // shown before level 1 is reached
//     metric(stats) -> number,     // the raw counter this family tracks
//     levels: [
//       { level: 1, target: 20, rarity: 'common',    label: 'Watchlist Hoarder I',   unlocks: '...' },
//       { level: 2, target: 50, rarity: 'rare',      label: 'Watchlist Hoarder II',  unlocks: '...' },
//       ...
//     ],
//   }
//
// evaluateProgressive() below turns that + the live metric value into the
// same { unlocked, progress, progressLabel } shape simple badges already
// return, plus { level, maxLevel, levelLabel, nextTarget, nextUnlocks,
// isProgressive: true } so the UI can show "Level III -> IV, 100/250" etc.
//
// XP is deliberately *derived*, not stored (see computeXP/computeLevelInfo
// below) — for a progressive badge that means XP = the sum of every level
// already reached's own reward, recomputed fresh from the single stored
// "current level" each time. Because it's a pure function of the current
// level (not an event log of "+25, then +50, then +100" writes), reaching
// level III can never accidentally re-grant level I or II's reward — there
// is nothing to double-count in the first place.
// ----------------------------------------------------------------------------
export const GENRE_COUNT = 15; // src/data/genres.js — keep in sync
export const MAX_FEATURED_BADGES = 4;

export const CATEGORIES = ['visible', 'hidden', 'milestone', 'social', 'special'];

// Founding Member is based on real account-creation date (Firebase Auth's
// user.metadata.creationTime, stored once as `joinedAt` — see
// ensureUserProfile in db.js), not signup order counted from whenever this
// feature shipped. That's what makes it correct for people who signed up
// long before badges existed. Adjust this cutoff to whatever "early" means
// for Cinewood.
export const FOUNDING_MEMBER_CUTOFF = '2026-09-01T00:00:00Z';

// Hidden Gem Hunter's "obscure" rule — documented here so it's easy to
// retune later without hunting through services/badges.js. A title
// qualifies as obscure when it clears the release-date floor (so brand
// new, not-yet-voted-on titles don't accidentally count) but stays under
// BOTH the popularity and vote-count ceiling — i.e. genuinely under-the-
// radar by TMDb's own signals, not just "nobody's rated it on Cinewood
// yet." Deterministic and re-runnable: same TMDb numbers always produce
// the same answer.
export const HIDDEN_GEM_RULE = {
  maxPopularity: 8,
  maxVoteCount: 300,
  minAgeDays: 30,
};

export function isObscureTitle({ popularity, voteCount, releaseDate }) {
  if (popularity == null && voteCount == null) return false;
  const ageOk = !releaseDate || (Date.now() - new Date(releaseDate).getTime()) / 86400000 >= HIDDEN_GEM_RULE.minAgeDays;
  const popOk = popularity == null || popularity <= HIDDEN_GEM_RULE.maxPopularity;
  const votesOk = voteCount == null || voteCount <= HIDDEN_GEM_RULE.maxVoteCount;
  return ageOk && popOk && votesOk;
}

// Community-average comparison used by Hot Take / Contrarian — needs a
// minimum number of OTHER ratings before "this disagrees with the group"
// is a meaningful statement.
export const HOT_TAKE_MIN_COMMUNITY_RATINGS = 5;
export const HOT_TAKE_MIN_GAP = 4; // stars, 0-10 scale

function done(isUnlocked) {
  return { unlocked: isUnlocked, progress: isUnlocked ? 1 : 0 };
}
function progress(current, target) {
  const cur = current || 0;
  return {
    unlocked: cur >= target,
    progress: Math.min(1, cur / target),
    progressLabel: `${Math.min(cur, target)}/${target}`,
  };
}

// Shared evaluator for every progressive badge. `current` is whatever
// badge.metric(stats) returned.
function evaluateProgressive(current, levels) {
  const cur = current || 0;
  let level = 0;
  for (const l of levels) {
    if (cur >= l.target) level = l.level;
    else break;
  }
  const maxLevel = levels.length;
  const isMaxed = level >= maxLevel;
  const currentLevelDef = level > 0 ? levels[level - 1] : null;
  const nextLevelDef = !isMaxed ? levels[level] : null;

  const floorTarget = level > 0 ? levels[level - 1].target : 0;
  const ceilingTarget = nextLevelDef ? nextLevelDef.target : levels[levels.length - 1].target;
  const denom = ceilingTarget - floorTarget;
  const withinLevelProgress = isMaxed ? 1 : (denom > 0 ? Math.min(1, (cur - floorTarget) / denom) : 1);

  return {
    unlocked: level >= 1,
    progress: isMaxed ? 1 : withinLevelProgress,
    progressLabel: isMaxed ? `${ceilingTarget}/${ceilingTarget}` : `${Math.min(cur, ceilingTarget)}/${ceilingTarget}`,
    isProgressive: true,
    level,
    maxLevel,
    isMaxed,
    currentValue: cur,
    levelLabel: currentLevelDef?.label || null,
    nextTarget: nextLevelDef?.target ?? null,
    nextLevelLabel: nextLevelDef?.label ?? null,
    nextUnlocks: nextLevelDef?.unlocks ?? null,
    rarity: (currentLevelDef || levels[0]).rarity, // current tier's color, or level-1's before first unlock
  };
}

function romanize(n) {
  return ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'][n] || String(n);
}

// Builds the `levels` array for a family from a plain [{target, rarity, unlocks}]
// list, filling in `level` + `label` from the badge's own display name.
function buildLevels(name, defs) {
  return defs.map((d, i) => ({
    level: i + 1,
    target: d.target,
    rarity: d.rarity,
    label: `${name} ${romanize(i + 1)}`,
    unlocks: d.unlocks,
  }));
}

export const BADGES = [
  // ==========================================================================
  // Existing catalog — unchanged ids, thresholds, rarities, evaluate logic.
  // Only `category`/`hidden` are newly added here. Living Archive's 500
  // requirement is untouched, per spec. `watchlist_hoarder`, `genre_explorer`
  // and `genre_completionist` have been superseded by progressive families
  // below (same underlying stats, so anyone already past their old
  // thresholds unlocks the new family's Level I the moment they load).
  // --------------------------------------------------------------------------
  {
    id: 'first_rating', name: 'First Rating', rarity: 'common', icon: 'Film',
    category: 'milestone', hidden: false,
    description: 'Rate your first title.',
    evaluate: (s) => done(s.ratingsCount >= 1),
  },
  {
    id: 'getting_started', name: 'Getting Started', rarity: 'common', icon: 'Star',
    category: 'milestone', hidden: false, adminEditable: true,
    description: 'Rate 10 titles.',
    metric: (s) => s.ratingsCount, target: 10,
  },
  {
    id: 'perfect_score', name: 'Perfect Score', rarity: 'common', icon: 'Sparkles',
    category: 'milestone', hidden: false,
    description: 'Give a 10/10.',
    evaluate: (s) => done(s.perfectScores >= 1),
  },
  {
    id: 'the_optimist', name: 'The Optimist', rarity: 'common', icon: 'Heart',
    category: 'visible', hidden: false, adminEditable: true,
    description: 'Rate 20 titles 8 or higher.',
    metric: (s) => s.highRatings, target: 20,
  },
  {
    id: 'social_butterfly', name: 'Social Butterfly', rarity: 'common', icon: 'Users',
    category: 'social', hidden: false, adminEditable: true,
    description: 'Add 5 friends.',
    metric: (s) => s.friendCount, target: 5,
  },
  {
    id: 'night_owl', name: 'Night Owl', rarity: 'common', icon: 'Moon',
    // Flipped to hidden per the new spec's own example list of good
    // hidden/behavior-based candidates — same evaluate logic as before.
    category: 'hidden', hidden: true, adminEditable: true,
    description: 'Rate something between midnight and 4am, 10 times.',
    metric: (s) => s.nightOwlRatings, target: 10,
  },

  // --- Rare ---
  {
    id: 'movie_buff', name: 'Movie Buff', rarity: 'rare', icon: 'Clapperboard',
    category: 'milestone', hidden: false, adminEditable: true,
    description: 'Rate 50 titles.',
    metric: (s) => s.ratingsCount, target: 50,
  },
  {
    id: 'horror_fanatic', name: 'Horror Fanatic', rarity: 'rare', icon: 'Ghost',
    category: 'visible', hidden: false, adminEditable: true,
    description: 'Rate 15 horror titles.',
    metric: (s) => s.horrorRatings, target: 15,
  },
  {
    id: 'binge_week', name: 'Binge Week', rarity: 'rare', icon: 'Flame',
    category: 'visible', hidden: false, adminEditable: true,
    description: 'Rate something 7 days in a row.',
    metric: (s) => s.currentStreak, target: 7,
  },
  {
    id: 'squad_goals', name: 'Squad Goals', rarity: 'rare', icon: 'UsersRound',
    category: 'social', hidden: false, adminEditable: true,
    description: '10 friends on Cinewood.',
    metric: (s) => s.friendCount, target: 10,
  },
  {
    id: 'watchlist_slayer', name: 'Watchlist Slayer', rarity: 'rare', icon: 'CheckCheck',
    category: 'visible', hidden: false, adminEditable: true,
    description: 'Rate 20 titles that were on your watchlist.',
    metric: (s) => s.watchlistConversions, target: 20,
  },
  {
    id: 'first_to_rate', name: 'First to Rate', rarity: 'rare', icon: 'Zap',
    category: 'visible', hidden: false, adminEditable: true,
    description: 'Be the first person on Cinewood to rate a title, 5 times.',
    metric: (s) => s.firstToRateCount, target: 5,
  },
  {
    id: 'harsh_critic', name: 'Harsh Critic', rarity: 'rare', icon: 'ThumbsDown',
    category: 'social', hidden: false,
    description: 'Lowest average rating among your friends (min. 10 ratings).',
    evaluate: (s) => done(!!s.isHarshCritic),
  },

  // --- Epic ---
  {
    id: 'cinephile', name: 'Cinephile', rarity: 'epic', icon: 'Crown',
    category: 'milestone', hidden: false, adminEditable: true,
    description: 'Rate 200 titles.',
    metric: (s) => s.ratingsCount, target: 200,
  },
  {
    id: 'marathoner', name: 'Marathoner', rarity: 'epic', icon: 'Trophy',
    category: 'visible', hidden: false, adminEditable: true,
    description: 'Rate something 30 days in a row.',
    metric: (s) => s.currentStreak, target: 30,
  },

  // --- Legendary ---
  {
    id: 'living_archive', name: 'Living Archive', rarity: 'legendary', icon: 'Landmark',
    category: 'milestone', hidden: false,
    description: 'Rate 500 titles.', // DO NOT CHANGE — protected requirement
    evaluate: (s) => progress(s.ratingsCount, 500),
  },
  {
    id: 'founding_member', name: 'Founding Member', rarity: 'legendary', icon: 'Sunrise',
    category: 'special', hidden: false,
    description: 'Joined Cinewood early.',
    evaluate: (s) => done(!!s.joinedAt && new Date(s.joinedAt) <= new Date(FOUNDING_MEMBER_CUTOFF)),
  },
  {
    // Computed server-side by the cinewood-duels Worker's cron job (wins +
    // watched hours + titles rated, each against an admin-configurable
    // threshold — see cinewood-duels-worker/src/cron/finalize.js's
    // syncJudgeProfile), then mirrored onto users/{uid}.isJudgeOfTheArena
    // as a plain boolean specifically so it can slot into this existing
    // badge system instead of needing its own separate unlock/notification
    // machinery. Same pattern as founding_member just above: a top-level
    // user-doc field pulled into buildStats (services/badges.js), not
    // something stored in badgeStats itself.
    id: 'judge_of_the_arena', name: 'Judge of the Arena', rarity: 'legendary', icon: 'Scale',
    category: 'special', hidden: false,
    description: 'Earn enough Duel wins, titles rated, and hours watched to become an official Judge of the Arena.',
    evaluate: (s) => done(s.isJudgeOfTheArena === true),
  },
  {
    id: 'perfectionist', name: 'Perfectionist', rarity: 'legendary', icon: 'Gem',
    category: 'milestone', hidden: false, adminEditable: true,
    description: 'Give ten 10/10 ratings.',
    metric: (s) => s.perfectScores, target: 10,
  },

  // --- 5 more ---
  {
    id: 'comeback_kid', name: 'Comeback Kid', rarity: 'common', icon: 'RotateCcw',
    category: 'special', hidden: false,
    description: 'Rate something after a 30+ day break.',
    evaluate: (s) => done(s.comebacks >= 1),
  },
  {
    id: 'speed_runner', name: 'Speed Runner', rarity: 'rare', icon: 'Gauge',
    category: 'special', hidden: false, adminEditable: true,
    description: 'Rate 5 titles in a single day.',
    metric: (s) => s.maxSameDayRatings, target: 5,
  },
  {
    id: 'time_capsule', name: 'Time Capsule', rarity: 'rare', icon: 'History',
    category: 'visible', hidden: false,
    description: 'Rate a title released before 1980.',
    evaluate: (s) => done(s.classicRatings >= 1),
  },
  {
    id: 'critics_eye', name: "Critic's Eye", rarity: 'epic', icon: 'PenLine',
    category: 'social', hidden: false, adminEditable: true,
    description: 'Write 20 reviews with your ratings.',
    metric: (s) => s.reviewsWritten, target: 20,
  },

  // ==========================================================================
  // Progressive families — new for v2. One badge, several levels, same
  // evolving medal. See evaluateProgressive() above.
  // --------------------------------------------------------------------------
  {
    id: 'watchlist_hoarder', name: 'Watchlist Hoarder', icon: 'Bookmark',
    category: 'milestone', hidden: false, progressive: true, adminEditable: true,
    description: 'Build up your watchlist.',
    metric: (s) => s.watchlistSize || 0,
    levels: buildLevels('Watchlist Hoarder', [
      { target: 20, rarity: 'common', unlocks: 'Archive Builder tier — a real backlog forming.' },
      { target: 50, rarity: 'common', unlocks: 'Bottomless Watchlist tier.' },
      { target: 100, rarity: 'rare', unlocks: 'Archive Builder complete.' },
      { target: 250, rarity: 'epic', unlocks: 'Bottomless Watchlist complete.' },
      { target: 500, rarity: 'legendary', unlocks: 'The Collector — maxed out.' },
    ]),
  },
  {
    id: 'genre_explorer', name: 'Genre Explorer', icon: 'Compass',
    category: 'milestone', hidden: false, progressive: true, adminEditable: true,
    description: 'Rate titles across different genres.',
    metric: (s) => (s.genresRated || []).length,
    levels: buildLevels('Genre Explorer', [
      { target: 5, rarity: 'common', unlocks: 'Genre Hopper tier.' },
      { target: 10, rarity: 'rare', unlocks: 'Genre Chameleon tier.' },
      { target: GENRE_COUNT, rarity: 'epic', unlocks: 'Every genre on Cinewood — Genre Completionist.' },
    ]),
  },
  {
    id: 'decade_hopper', name: 'Decade Hopper', icon: 'Calendar',
    category: 'visible', hidden: false, progressive: true, adminEditable: true,
    description: 'Rate titles from different decades.',
    metric: (s) => (s.decadesRated || []).length,
    levels: buildLevels('Decade Hopper', [
      { target: 5, rarity: 'common', unlocks: 'A real spread across film history.' },
      { target: 8, rarity: 'epic', unlocks: 'Time Traveler — nearly every decade of cinema.' },
    ]),
  },
  {
    id: 'auteur', name: "Director's Cut", icon: 'Video',
    category: 'special', hidden: false, progressive: true, adminEditable: true,
    description: 'Rate multiple titles from the same director.',
    metric: (s) => s.directorMaxCount || 0,
    levels: buildLevels("Director's Cut", [
      { target: 5, rarity: 'rare', unlocks: 'Auteur tier.' },
      { target: 10, rarity: 'epic', unlocks: "You know this director's whole body of work." },
    ]),
  },
  {
    id: 'franchise_fanatic', name: 'Franchise Fanatic', icon: 'Layers',
    category: 'special', hidden: false, progressive: true, adminEditable: true,
    description: 'Rate multiple titles from the same TMDb collection/franchise.',
    metric: (s) => s.collectionMaxCount || 0,
    levels: buildLevels('Franchise Fanatic', [
      { target: 3, rarity: 'common', unlocks: 'Deep in one franchise.' },
      { target: 5, rarity: 'rare', unlocks: 'A dedicated franchise fan.' },
    ]),
  },
  {
    id: 'hidden_gem_hunter', name: 'Hidden Gem Hunter', icon: 'Gem',
    category: 'special', hidden: false, progressive: true, adminEditable: true,
    // See HIDDEN_GEM_RULE above for the exact, deterministic obscurity
    // threshold this counts against.
    description: 'Rate titles that fly under the radar (low TMDb popularity/vote count).',
    metric: (s) => s.obscureRatingsCount || 0,
    levels: buildLevels('Hidden Gem Hunter', [
      { target: 5, rarity: 'rare', unlocks: 'Off the Radar tier.' },
      { target: 10, rarity: 'epic', unlocks: 'A genuine curator of the overlooked.' },
    ]),
  },
  {
    id: 'movie_psychic', name: 'Movie Psychic', icon: 'Eye',
    category: 'special', hidden: false, progressive: true, adminEditable: true,
    // Fed by services/predictions.js — a prediction "hits" when it lands
    // within +/-1 star of the eventual actual rating.
    description: 'Correctly predict your own eventual rating before you give it.',
    metric: (s) => s.predictionsCorrect || 0,
    levels: buildLevels('Movie Psychic', [
      { target: 3, rarity: 'rare', unlocks: 'A knack for knowing your own taste.' },
      { target: 10, rarity: 'epic', unlocks: 'You basically already know how you will feel.' },
    ]),
  },
  {
    id: 'contrarian', name: 'Contrarian', icon: 'Swords',
    category: 'hidden', hidden: true, progressive: true, adminEditable: true,
    description: 'Rate titles significantly differently from the Cinewood community average.',
    metric: (s) => s.hotTakeCount || 0,
    levels: buildLevels('Contrarian', [
      { target: 5, rarity: 'rare', unlocks: 'A track record of hot takes.' },
      { target: 10, rarity: 'epic', unlocks: 'Certified contrarian.' },
    ]),
  },

  // --- Social — fed by services/friendRecommendations.js ---
  {
    id: 'taste_maker', name: 'Taste Maker', icon: 'Sparkle',
    category: 'social', hidden: false, progressive: true, adminEditable: true,
    // Only a positive "I will" response counts — see
    // recordSuccessfulRecommendation in services/badges.js.
    description: 'Successfully recommend titles to friends who go on to watch them.',
    metric: (s) => s.successfulRecommendationCount || 0,
    levels: buildLevels('Taste Maker', [
      { target: 3, rarity: 'common', unlocks: 'People trust your picks.' },
      { target: 10, rarity: 'rare', unlocks: 'A reliable source of good recommendations.' },
      { target: 25, rarity: 'epic', unlocks: 'The friend everyone asks "what should I watch?"' },
    ]),
  },
  {
    id: 'influencer', name: 'Influencer', icon: 'Radio',
    category: 'social', hidden: false, progressive: true, adminEditable: true,
    // Distinct FRIENDS with a successful recommendation, not repeat
    // recommendations to the same person — see badges.js comment.
    description: 'Get successful recommendations across multiple different friends.',
    metric: (s) => (s.distinctRecommendedFriends || []).length,
    levels: buildLevels('Influencer', [
      { target: 3, rarity: 'rare', unlocks: 'Your taste is spreading.' },
      { target: 8, rarity: 'epic', unlocks: 'A genuine tastemaker across the whole friend group.' },
    ]),
  },
  {
    id: 'movie_buddy', name: 'Movie Buddy', icon: 'UserCheck',
    category: 'social', hidden: false, progressive: true, adminEditable: true,
    // Computed on-demand from CompatibilityScreen (see
    // services/compatibility.js), not per-activity — see badges.js.
    description: 'Build up significant shared rating history with a friend.',
    metric: (s) => s.bestSharedRatingsCount || 0,
    levels: buildLevels('Movie Buddy', [
      { target: 15, rarity: 'rare', unlocks: 'A real shared watch history with someone.' },
      { target: 40, rarity: 'epic', unlocks: 'You two have basically watched the same movies.' },
    ]),
  },

  // ==========================================================================
  // New simple (single-level) badges — v2 catalog additions.
  // --------------------------------------------------------------------------
  {
    id: 'series_completionist', name: 'Series Completionist', rarity: 'epic', icon: 'ListChecks',
    category: 'special', hidden: false,
    description: 'Rate every title in a TMDb collection/franchise.',
    evaluate: (s) => done((s.franchiseCompletions || []).length >= 1),
  },
  {
    id: 'movie_marathoner', name: 'Movie Marathoner', rarity: 'rare', icon: 'Popcorn',
    category: 'visible', hidden: false, adminEditable: true,
    description: 'Rate 10 titles within any 7-day window.',
    metric: (s) => s.max7DayRatings, target: 10,
  },
  {
    id: 'hot_take', name: 'Hot Take', icon: 'Flame',
    category: 'hidden', hidden: true,
    description: `Give a rating that differs from the Cinewood community average by ${HOT_TAKE_MIN_GAP}+ stars.`,
    evaluate: (s) => done((s.hotTakeCount || 0) >= 1),
  },
  {
    id: 'changed_my_mind', name: 'Changed My Mind', icon: 'RefreshCcw',
    category: 'hidden', hidden: true,
    description: 'Edit a rating after first giving it.',
    evaluate: (s) => done((s.ratingEditCount || 0) >= 1),
  },
  {
    id: 'second_opinion', name: 'Second Opinion', icon: 'MessageSquareDiff',
    category: 'hidden', hidden: true,
    description: 'Edit a rating to something dramatically different.',
    evaluate: (s) => done((s.bigRatingChangeCount || 0) >= 1),
  },
  {
    id: 'three_peat', name: 'Three-Peat', icon: 'Repeat',
    category: 'hidden', hidden: true, adminEditable: true, thresholdMode: 'done',
    description: 'Rate something 3 days in a row.',
    metric: (s) => s.longestStreak || 0, target: 3,
  },
  {
    id: 'dedicated_cinephile', name: 'Dedicated Cinephile', rarity: 'rare', icon: 'CalendarCheck',
    category: 'milestone', hidden: false, adminEditable: true,
    description: 'Be active on Cinewood on 30 different days.',
    metric: (s) => s.activeDaysCount, target: 30,
  },
  {
    id: 'weekend_watcher', name: 'Weekend Watcher', rarity: 'rare', icon: 'Sofa',
    category: 'special', hidden: false, adminEditable: true,
    description: 'Rate something on 10 different weekends.',
    metric: (s) => s.weekendDaysCount, target: 10,
  },
  {
    id: 'twin_tastes', name: 'Twin Tastes', icon: 'Users2',
    category: 'hidden', hidden: true, adminEditable: true, thresholdMode: 'done',
    // Computed on-demand from CompatibilityScreen — see badges.js. The
    // compatibility engine's own SHARED_CONFIDENCE_CAP already requires a
    // meaningful number of shared titles before trusting rating-agreement
    // over a coarse genre guess, so a high stored match % here is never
    // based on a single overlapping title.
    description: 'Reach a very high taste match with a friend.',
    metric: (s) => s.bestTasteMatchPercent || 0, target: 85,
  },

  // --- Cinewood Cfinder ---
  {
    id: 'cfinder_curious', name: 'Cfinder Curious', rarity: 'common', icon: 'Compass',
    category: 'special', hidden: false,
    description: 'Use Cinewood Cfinder to find something to watch.',
    evaluate: (s) => done((s.cfinderUsesTotal || 0) >= 1),
  },
  {
    id: 'cfinder_regular', name: 'Cfinder Regular', icon: 'Sparkles',
    category: 'special', hidden: false, progressive: true, adminEditable: true,
    description: 'Let Cinewood Cfinder pick your movie night, again and again.',
    metric: (s) => s.cfinderUsesTotal || 0,
    levels: buildLevels('Cfinder Regular', [
      { target: 10, rarity: 'rare', unlocks: 'Cfinder Devotee tier.' },
      { target: 30, rarity: 'epic', unlocks: 'You never scroll aimlessly anymore.' },
    ]),
  },
  {
    id: 'took_the_pick', name: 'Took the Pick', icon: 'ThumbsUp',
    category: 'special', hidden: false,
    // Fed by ContentDetailScreen when a rating is submitted on a title that
    // was reached via a Cfinder result — see badgeMeta.fromCfinder /
    // recordRatingAdded's cfinderFollowThroughCount handling.
    description: 'Rate a title that Cinewood Cfinder recommended to you.',
    evaluate: (s) => done((s.cfinderFollowThroughCount || 0) >= 1),
  },
];

// Progressive badges declare `metric` + `levels` instead of `evaluate` —
// wire evaluateProgressive() in for every one of them, once, here, so each
// definition above stays a plain data literal.
//
// Simple `adminEditable` badges are the same idea: they declare `metric` +
// `target` (and, for the handful that were originally done()-based instead
// of progress()-based, `thresholdMode: 'done'`) instead of a hardcoded
// `evaluate`. Reading `b.target`/`b.levels[i].target` at call time — not
// baking the number into a closure — is what makes runtime threshold
// overrides (see applyBadgeThresholdOverrides below) actually take effect:
// mutating the plain data property is enough, nothing needs re-wiring.
BADGES.forEach((b) => {
  if (b.progressive && !b.evaluate) {
    b.evaluate = (s) => evaluateProgressive(b.metric(s), b.levels);
  } else if (!b.progressive && b.target != null && b.metric && !b.evaluate) {
    b.evaluate = (s) => (
      b.thresholdMode === 'done' ? done(b.metric(s) >= b.target) : progress(b.metric(s), b.target)
    );
  }
});

// ----------------------------------------------------------------------------
// Admin-adjustable thresholds (Dev Panel -> Badges)
//
// A snapshot of every `adminEditable` badge's shipped-with-the-app target(s),
// taken immediately after the catalog above is built and before any override
// can have been applied — this is what "Reset to default" in the admin panel
// restores. Simple badges map to a single number; progressive badges map to
// an array of per-level numbers, in level order.
// ----------------------------------------------------------------------------
export const DEFAULT_BADGE_THRESHOLDS = BADGES.reduce((acc, b) => {
  if (!b.adminEditable) return acc;
  acc[b.id] = b.progressive ? b.levels.map((l) => l.target) : b.target;
  return acc;
}, {});

// Every badge the admin panel is allowed to touch, in catalog order — the
// UI reads name/icon/rarity/levels straight off these live BADGES entries,
// so it always matches whatever's actually being evaluated.
export function getEditableBadges() {
  return BADGES.filter((b) => b.adminEditable);
}

// The live threshold(s) currently in effect for one badge — same shape as
// DEFAULT_BADGE_THRESHOLDS' values (number, or number[] for progressive).
export function getCurrentBadgeThresholds() {
  return BADGES.reduce((acc, b) => {
    if (!b.adminEditable) return acc;
    acc[b.id] = b.progressive ? b.levels.map((l) => l.target) : b.target;
    return acc;
  }, {});
}

// Mutates the live BADGES catalog in place so every subsequent evaluate()
// call — for every user, the next time their badge stats are computed —
// uses the overridden number(s). `overrides` is `{ [badgeId]: number }` for
// simple badges or `{ [badgeId]: number[] }` (per level, in order) for
// progressive ones; missing/invalid entries just leave that badge at
// whatever it was already set to. This does NOT retroactively re-check any
// individual user's already-stored unlocked/level state — it only changes
// what the next evaluation compares against. The existing revoke/upgrade
// machinery in services/badges.js (see classifyBadges) is what actually
// notices the difference and locks or unlocks the badge for each user, the
// next time that user's badge stats are evaluated (opening Profile/Badges,
// or their next rating activity).
export function applyBadgeThresholdOverrides(overrides) {
  if (!overrides) return;
  for (const badge of BADGES) {
    if (!badge.adminEditable) continue;
    const override = overrides[badge.id];
    if (override == null) continue;
    if (badge.progressive) {
      if (!Array.isArray(override)) continue;
      badge.levels.forEach((lvl, i) => {
        const v = override[i];
        if (typeof v === 'number' && Number.isFinite(v) && v > 0) lvl.target = v;
      });
    } else if (typeof override === 'number' && Number.isFinite(override) && override > 0) {
      badge.target = override;
    }
  }
}

// ----------------------------------------------------------------------------
// Activity XP — a second, independent XP source alongside badge XP (see
// computeXP above), awarded directly for the act of rating something
// rather than for crossing a badge milestone. This is what makes rating
// day-to-day feel rewarding on its own, not just something that
// eventually adds up to a badge.
//
// Every rating gives a flat base (rating itself is the habit worth
// rewarding, regardless of what got rated), plus a bonus scaled by the
// title's total runtime in hours. `runtimeMinutes` already means the
// right thing for both a movie and a show without needing separate
// logic: for a movie it's the movie's own runtime; for a show it's
// number_of_episodes * average episode length (see services/tmdb.js),
// i.e. it already grows with both season count and episode count. So a
// 5-season, 100-episode show naturally earns far more than a single
// movie, and a 2-season show earns more than a 1-season one, purely
// because each has more total runtime — no separate per-season/
// per-episode counting needed. Capped so one enormous long-runner can't
// single-handedly dwarf everyone else's XP.
//
// v2 formula (replaced the flat-base + per-hour version above): straight
// "1 hour watched = 1 XP," rounded to the nearest hour, with a floor of 1
// so nothing ever rounds down to zero, and a cap so one enormous
// long-running show still can't dwarf everyone else's XP outright.
// ACTIVITY_XP_FORMULA_VERSION below is what drives the one-time recount of
// every existing user's activityXP onto this formula — see
// ensureActivityXpMigrated in services/badges.js.
export const RATING_XP_RUNTIME_CAP_HOURS = 60; // a full long-running show's worth, still bounded
export const ACTIVITY_XP_FORMULA_VERSION = 2;

export function computeRatingActivityXP({ mediaType, runtimeMinutes }) {
  if (runtimeMinutes > 0) {
    const hours = Math.min(runtimeMinutes / 60, RATING_XP_RUNTIME_CAP_HOURS);
    return Math.max(1, Math.round(hours));
  }
  // Runtime metadata not loaded yet at rating time (rare — happens if
  // TMDb enrichment hasn't landed) — still worth a small flat amount
  // rather than zero, so XP isn't punished by fetch timing. A rough
  // "typical length" guess per type, not a real measurement.
  return mediaType === 'tv' ? 4 : 2;
}

export function computeXP(allBadges) {
  return allBadges.reduce((sum, b) => {
    if (!b.unlocked) return sum;
    if (b.isProgressive) {
      // Sum of every level up to (and including) the current one, purely
      // derived from the level currently stored — never an accumulation
      // of past write events, so an upgrade can't double-grant.
      const levelsSoFar = b.levels.slice(0, b.level);
      return sum + levelsSoFar.reduce((s2, l) => s2 + (XP_BY_RARITY[l.rarity] || 0), 0);
    }
    return sum + (XP_BY_RARITY[b.rarity] || 0);
  }, 0);
}

// ----------------------------------------------------------------------------
// XP / Collection Level — deliberately derived, not stored. XP is just a
// weighted count of badges you already have; recomputing it from
// `getBadgeShelfData`'s output means there's no separate number that can
// drift out of sync with your actual badges, and no extra write path to
// get wrong.
// ----------------------------------------------------------------------------
export const XP_BY_RARITY = { common: 10, rare: 25, epic: 50, legendary: 100 };

// 20 bands of 5 levels each, covering levels 1–100. A new title every 5
// levels — index i covers levels (5*i + 1) through (5*i + 5).
const LEVEL_TITLES = [
  'Movie Rookie',        // 1–5
  'Film Fan',            // 6–10
  'Movie Buff',          // 11–15
  'Cinephile',           // 16–20
  'Screen Scholar',      // 21–25
  'Genre Explorer',      // 26–30
  'Reel Enthusiast',     // 31–35
  'Film Connoisseur',    // 36–40
  'Critic in Training',  // 41–45
  'Cinema Devotee',      // 46–50
  'Archive Explorer',    // 51–55
  'Festival Veteran',    // 56–60
  'Auteur Apprentice',   // 61–65
  'Projection Master',   // 66–70
  'Cinema Sage',         // 71–75
  'Studio Veteran',      // 76–80
  'Film Vanguard',       // 81–85
  'Celluloid Icon',      // 86–90
  'Cinema Luminary',     // 91–95
  'Cinema Legend',       // 96–100
];

// Threshold to reach each level (index 0 = level 1's requirement, i.e. 0 XP).
// Past level 100, level keeps climbing but the title holds at "Cinema
// Legend" — intentional; the numeric level is what keeps incrementing
// indefinitely for people who fully complete the catalog.
//
// Rescaled for the v2 "1 hour = 1 XP" formula above, which hands out
// roughly a third to a fifth of what the old per-rating formula did.
//
// BASE went 18 → 36 after the level still outran the XP number even post-
// migration: with BASE=18, badgeXP (10/25/50/100 per badge, UNCHANGED —
// see computeXP/XP_BY_RARITY above) started making up a much bigger share
// of total XP than before, simply because activityXP got so much smaller
// around it. A single badge unlock (worth as much as 25-100 hours of
// ratings) could visibly jump the level while the XP number itself only
// ticks up slowly from day-to-day rating — reading as "level is ahead of
// my XP" even though the math was technically consistent. Doubling BASE
// requires roughly twice the total XP per level, which gives activityXP
// more room to actually matter next to a badge-unlock lump sum, and
// generally slows the whole curve down the same way the formula itself
// got slowed down. New reference points: level 2 ≈ 36 XP (a double-digit
// handful of ratings), level 20 (end of "Cinephile") ≈ 3,200 XP, level 50
// ≈ 12,700 XP, level 100 ≈ 35,500 XP — each one roughly double the old
// curve's numbers, same shape.
function levelThreshold(level) {
  if (level <= 1) return 0;
  return Math.round(36 * Math.pow(level - 1, 1.5));
}

export function computeLevelInfo(xp) {
  let level = 1;
  while (levelThreshold(level + 1) <= xp) level += 1;
  const floor = levelThreshold(level);
  const ceiling = levelThreshold(level + 1);
  const titleIndex = Math.min(Math.floor((level - 1) / 5), LEVEL_TITLES.length - 1);
  const title = LEVEL_TITLES[titleIndex];
  return {
    level, title, xp,
    xpIntoLevel: xp - floor,
    xpForLevel: ceiling - floor,
    xpToNext: Math.max(0, ceiling - xp),
  };
}
