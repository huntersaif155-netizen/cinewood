import { getUserRatings, getAllContent } from './db';
import { isFullyRated } from './seasonRatings';

// ---------------------------------------------------------------------------
// Cinewood Taste Compatibility Engine
// ---------------------------------------------------------------------------
// One entry point, getTasteCompatibility(userIdA, userIdB), returns
// everything both the compact profile card and the full compatibility page
// need, so the UI layer never has to compute taste logic itself.
//
// How the match % is built (in plain terms):
//   - If the two of you have rated a bunch of the same titles, the score is
//     based mostly on HOW you rated them (do you agree title-by-title?).
//   - If you barely overlap on what you've watched, the score leans on
//     GENRE taste instead (do you gravitate to the same kinds of movies?).
//   - The more shared titles you have, the more the score trusts the
//     title-by-title agreement over the genre guess. This ramps smoothly
//     (via sharedConfidence below) instead of jumping at a hard cutoff.
// ---------------------------------------------------------------------------

const POSITIVE_THRESHOLD = 7;   // stars (0-10), "rated it highly"
const NEGATIVE_THRESHOLD = 4;   // stars (0-10), "didn't like it"
const DISAGREEMENT_GAP = 4;     // min star gap (0-10) to count as a real disagreement
// Exported: services/badges.js's Movie Buddy/Twin Tastes hook (see
// CompatibilityScreen) reuses this exact threshold as its own "enough
// shared titles to be meaningful" gate, rather than picking a second,
// possibly-inconsistent number.
export const SHARED_CONFIDENCE_CAP = 8; // shared-rating count at which we fully trust rating-agreement over genre overlap
const MAX_LIST_ITEMS = 12;

// --- small stats helpers ---------------------------------------------------

function mean(nums) {
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

// Pearson correlation between two equal-length arrays. Returns null when it
// can't be computed (fewer than 3 points, or no variance in one side, e.g.
// someone who rated every shared title exactly the same).
function pearsonCorrelation(xs, ys) {
  const n = xs.length;
  if (n < 3) return null;
  const mx = mean(xs);
  const my = mean(ys);
  let num = 0, dx2 = 0, dy2 = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  if (dx2 === 0 || dy2 === 0) return null;
  return num / Math.sqrt(dx2 * dy2);
}

// Builds a genre -> average-stars map for one user's ratings, plus a
// genre -> count map used for cosine similarity weighting.
function buildGenreProfile(userRatings) {
  const sum = new Map();
  const count = new Map();
  userRatings.forEach(({ content, rating }) => {
    const stars = rating.stars || 0;
    (content.genres || []).forEach((g) => {
      sum.set(g, (sum.get(g) || 0) + stars);
      count.set(g, (count.get(g) || 0) + 1);
    });
  });
  const avg = new Map();
  sum.forEach((total, genre) => avg.set(genre, total / count.get(genre)));
  return { avg, count };
}

function genreCosineSimilarity(profileA, profileB) {
  const genres = new Set([...profileA.avg.keys(), ...profileB.avg.keys()]);
  if (genres.size === 0) return null;
  let dot = 0, magA = 0, magB = 0;
  genres.forEach((g) => {
    const a = profileA.avg.get(g) || 0;
    const b = profileB.avg.get(g) || 0;
    dot += a * b;
    magA += a * a;
    magB += b * b;
  });
  if (magA === 0 || magB === 0) return null;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

function favoriteGenres(profile, limit = 5) {
  return [...profile.avg.entries()]
    .filter(([, avgStars]) => avgStars >= POSITIVE_THRESHOLD)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([genre, avgStars]) => ({ genre, avgStars: Math.round(avgStars * 10) / 10 }));
}

function compatibilityLabel(pct) {
  if (pct >= 90) return 'Practically Twins';
  if (pct >= 75) return 'Great Match';
  if (pct >= 60) return 'Good Match';
  if (pct >= 45) return 'Mixed Taste';
  if (pct >= 30) return 'Different Wavelengths';
  return 'Polar Opposites';
}

function toCard(item, extra = {}) {
  return {
    contentId: item.content.id,
    name: item.content.name,
    thumbnailUrl: item.content.thumbnailUrl,
    genres: item.content.genres || [],
    ...extra,
  };
}

// ---------------------------------------------------------------------------

// `full` pulls in everything CompatibilityScreen's full page needs,
// including personalizedRecommendations -- which requires scanning the
// ENTIRE content catalog for titles neither person has rated. That's a
// legitimately heavy read (one per title in the whole library) and has no
// business running just because a profile card is rendering a match %.
//
// The compact card on PublicProfileScreen only ever reads tasteMatchPercent,
// label, favoriteGenresInCommon and moviesBothRatedHighly -- none of which
// need the full catalog. So by default (full: false) this skips
// getAllContent()/personalizedRecommendations entirely and lets each
// getUserRatings() call resolve content only for the titles that person
// actually rated (a handful of docs, not the whole library).
//
// `ratingsB` lets a caller that already fetched userB's ratings for its own
// display (PublicProfileScreen does, for the "ratings" preview strip) hand
// them over instead of triggering a second identical Firestore query.
export async function getTasteCompatibility(userIdA, userIdB, { full = false, ratingsB: providedRatingsB } = {}) {
  if (!userIdA || !userIdB || userIdA === userIdB) return null;

  const allContent = full ? await getAllContent() : null;
  const [rawRatingsA, rawRatingsB] = await Promise.all([
    getUserRatings(userIdA, allContent ? { allContent } : undefined),
    providedRatingsB
      ? Promise.resolve(providedRatingsB)
      : getUserRatings(userIdB, allContent ? { allContent } : undefined),
  ]);

  // Shows with seasons still unrated are left out of the comparison, for both
  // people.
  const ratingsA = rawRatingsA.filter((r) => isFullyRated(r.rating));
  const ratingsB = rawRatingsB.filter((r) => isFullyRated(r.rating));

  const byIdA = new Map(ratingsA.map((r) => [r.content.id, r]));
  const byIdB = new Map(ratingsB.map((r) => [r.content.id, r]));

  const sharedIds = [...byIdA.keys()].filter((id) => byIdB.has(id));
  const shared = sharedIds.map((id) => ({
    content: byIdA.get(id).content,
    starsA: byIdA.get(id).rating.stars || 0,
    starsB: byIdB.get(id).rating.stars || 0,
  }));

  // --- rating agreement on shared titles ---
  const starsA = shared.map((s) => s.starsA);
  const starsB = shared.map((s) => s.starsB);
  const meanAbsDiff = shared.length ? mean(shared.map((s) => Math.abs(s.starsA - s.starsB))) : null;
  const closenessScore = meanAbsDiff != null ? Math.max(0, 100 - (meanAbsDiff / 10) * 100) : null;
  const correlation = pearsonCorrelation(starsA, starsB);
  const correlationScore = correlation != null ? ((correlation + 1) / 2) * 100 : null;

  let ratingAgreementScore = null;
  if (closenessScore != null) {
    ratingAgreementScore = correlationScore != null
      ? 0.6 * closenessScore + 0.4 * correlationScore
      : closenessScore;
  }

  // --- genre taste overlap (works even with zero shared titles) ---
  const profileA = buildGenreProfile(ratingsA);
  const profileB = buildGenreProfile(ratingsB);
  const genreSimilarity = genreCosineSimilarity(profileA, profileB); // 0-1 or null
  const genreScore = genreSimilarity != null ? genreSimilarity * 100 : null;

  // --- blend into one match % ---
  // The more shared ratings you have, the more weight goes to how you
  // actually rated those titles vs. general genre taste.
  const sharedConfidence = Math.min(1, shared.length / SHARED_CONFIDENCE_CAP);
  let matchPercent;
  if (ratingAgreementScore != null && genreScore != null) {
    matchPercent = sharedConfidence * ratingAgreementScore + (1 - sharedConfidence) * genreScore;
  } else if (ratingAgreementScore != null) {
    matchPercent = ratingAgreementScore;
  } else if (genreScore != null) {
    matchPercent = genreScore;
  } else {
    matchPercent = null; // neither user has rated enough to compare
  }
  const tasteMatchPercent = matchPercent != null ? Math.round(matchPercent) : null;
  const label = tasteMatchPercent != null ? compatibilityLabel(tasteMatchPercent) : 'Not Enough Data Yet';

  // --- favorite genres in common ---
  const favA = favoriteGenres(profileA);
  const favB = favoriteGenres(profileB);
  const favASet = new Map(favA.map((f) => [f.genre, f.avgStars]));
  const favoriteGenresInCommon = favB
    .filter((f) => favASet.has(f.genre))
    .map((f) => ({
      genre: f.genre,
      combinedAffinity: Math.round(((favASet.get(f.genre) + f.avgStars) / 2) * 10) / 10,
    }))
    .sort((a, b) => b.combinedAffinity - a.combinedAffinity);

  // --- movies both rated highly ---
  const moviesBothRatedHighly = shared
    .filter((s) => s.starsA >= POSITIVE_THRESHOLD && s.starsB >= POSITIVE_THRESHOLD)
    .sort((a, b) => (b.starsA + b.starsB) - (a.starsA + a.starsB))
    .slice(0, MAX_LIST_ITEMS)
    .map((s) => toCard({ content: s.content }, { starsA: s.starsA, starsB: s.starsB }));

  // --- biggest disagreements ---
  const biggestDisagreements = shared
    .filter((s) => Math.abs(s.starsA - s.starsB) >= DISAGREEMENT_GAP)
    .sort((a, b) => Math.abs(b.starsA - b.starsB) - Math.abs(a.starsA - a.starsB))
    .slice(0, MAX_LIST_ITEMS)
    .map((s) => toCard({ content: s.content }, {
      starsA: s.starsA,
      starsB: s.starsB,
      gap: Math.round(Math.abs(s.starsA - s.starsB) * 10) / 10,
    }));

  // "Opposite opinions" for the full page, a stricter subset: one person
  // loved it, the other didn't like it at all.
  const oppositeOpinions = shared
    .filter((s) =>
      (s.starsA >= POSITIVE_THRESHOLD && s.starsB <= NEGATIVE_THRESHOLD) ||
      (s.starsB >= POSITIVE_THRESHOLD && s.starsA <= NEGATIVE_THRESHOLD)
    )
    .sort((a, b) => Math.abs(b.starsA - b.starsB) - Math.abs(a.starsA - a.starsB))
    .slice(0, MAX_LIST_ITEMS)
    .map((s) => toCard({ content: s.content }, { starsA: s.starsA, starsB: s.starsB }));

  // --- watch gaps: what each person has seen that the other hasn't ---
  const onlyTheyWatched = ratingsB
    .filter((r) => !byIdA.has(r.content.id))
    .sort((a, b) => (b.rating.stars || 0) - (a.rating.stars || 0))
    .slice(0, MAX_LIST_ITEMS)
    .map((r) => toCard(r, { stars: r.rating.stars }));

  const onlyYouWatched = ratingsA
    .filter((r) => !byIdB.has(r.content.id))
    .sort((a, b) => (b.rating.stars || 0) - (a.rating.stars || 0))
    .slice(0, MAX_LIST_ITEMS)
    .map((r) => toCard(r, { stars: r.rating.stars }));

  // --- rating-similarity graph data (for the full page) ---
  const ratingSimilarityGraph = shared
    .map((s) => ({
      contentId: s.content.id,
      name: s.content.name,
      starsA: s.starsA,
      starsB: s.starsB,
      diff: Math.round(Math.abs(s.starsA - s.starsB) * 10) / 10,
    }))
    .sort((a, b) => a.diff - b.diff);

  // --- genre overlap breakdown (for the full page) ---
  const allGenres = new Set([...profileA.avg.keys(), ...profileB.avg.keys()]);
  const genreOverlap = [...allGenres]
    .map((genre) => ({
      genre,
      avgStarsA: profileA.avg.has(genre) ? Math.round(profileA.avg.get(genre) * 10) / 10 : null,
      avgStarsB: profileB.avg.has(genre) ? Math.round(profileB.avg.get(genre) * 10) / 10 : null,
      countA: profileA.count.get(genre) || 0,
      countB: profileB.count.get(genre) || 0,
    }))
    .sort((a, b) => {
      const scoreA = (a.avgStarsA || 0) + (a.avgStarsB || 0);
      const scoreB = (b.avgStarsA || 0) + (b.avgStarsB || 0);
      return scoreB - scoreA;
    });

  // --- viewing habits (for the full page) ---
  const totalMinutesA = ratingsA.reduce((sum, r) => sum + (r.content.runtimeMinutes || 0), 0);
  const totalMinutesB = ratingsB.reduce((sum, r) => sum + (r.content.runtimeMinutes || 0), 0);
  const viewingHabits = {
    totalRatedA: ratingsA.length,
    totalRatedB: ratingsB.length,
    avgRatingGivenA: mean(ratingsA.map((r) => r.rating.stars || 0)),
    avgRatingGivenB: mean(ratingsB.map((r) => r.rating.stars || 0)),
    totalHoursWatchedA: Math.round(totalMinutesA / 60),
    totalHoursWatchedB: Math.round(totalMinutesB / 60),
    sharedTitlesCount: shared.length,
    overlapPercentOfA: ratingsA.length ? Math.round((shared.length / ratingsA.length) * 100) : 0,
    overlapPercentOfB: ratingsB.length ? Math.round((shared.length / ratingsB.length) * 100) : 0,
  };

  // --- personalized recommendations based on both ---
  // Full-catalog scan -- only worth paying for on the full compatibility
  // page, which is the only place this field is ever shown.
  const personalizedRecommendations = full
    ? await buildCombinedRecommendations({ profileA, profileB, byIdA, byIdB, allContent })
    : [];

  return {
    tasteMatchPercent,
    label,
    favoriteGenresInCommon,
    moviesBothRatedHighly,
    biggestDisagreements,
    onlyTheyWatched,
    onlyYouWatched,

    // full-page extras
    ratingSimilarityGraph,
    sharedFavorites: moviesBothRatedHighly,
    oppositeOpinions,
    genreOverlap,
    viewingHabits,
    personalizedRecommendations,

    // raw numbers, in case the UI wants to show/debug them
    meta: {
      sharedTitleCount: shared.length,
      meanAbsDiff,
      correlation,
      genreSimilarity,
    },
  };
}

// Recommends titles neither person has rated yet, scored by how well they
// fit BOTH people's genre taste, so it's a genuine "you'd both like this"
// pick, not just one person's list shown to the other.
async function buildCombinedRecommendations({ profileA, profileB, byIdA, byIdB, allContent }) {
  allContent = allContent || (await getAllContent());
  const unratedByEither = allContent.filter((c) => !byIdA.has(c.id) && !byIdB.has(c.id));
  if (unratedByEither.length === 0) return [];

  const affinity = (profile, genres) => {
    if (!genres || genres.length === 0) return 0;
    const scores = genres.map((g) => profile.avg.get(g) || 0);
    return mean(scores) / 10; // 0-1
  };

  // The same real-world title can exist as more than one `content` doc
  // (e.g. two different people each added it before either rated it),
  // same tmdbId/name, different doc ids. Without deduping, both docs pass
  // the "neither of you has rated this" filter above and the same poster
  // shows up twice in "Picks for both of you". Key by tmdbId when present
  // (the reliable cross-doc identity), else by name+year, and keep only
  // the highest-scoring instance of each title.
  const dedupeKey = (c) => (c.tmdbId ? `tmdb:${c.tmdbId}` : `name:${(c.name || '').trim().toLowerCase()}:${c.year || ''}`);

  const bestByTitle = new Map();
  unratedByEither.forEach((c) => {
    const aScore = affinity(profileA, c.genres);
    const bScore = affinity(profileB, c.genres);
    if (aScore === 0 && bScore === 0) return;
    // Reward genres BOTH of you like over one person's favorite the other
    // is neutral on, min() so a genre only one of you likes can't carry it.
    const combined = Math.min(aScore, bScore) * 1.5 + (aScore + bScore) / 2;
    const qualityBoost = (c.tmdbRating || 0) / 20; // small nudge toward well-regarded titles
    const score = combined + qualityBoost;

    const key = dedupeKey(c);
    const existing = bestByTitle.get(key);
    if (!existing || score > existing.score) {
      bestByTitle.set(key, { content: c, score });
    }
  });

  return [...bestByTitle.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_LIST_ITEMS)
    .map(({ content }) => toCard({ content }));
}
