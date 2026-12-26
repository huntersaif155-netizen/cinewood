// Helpers for per-season ratings of a show, shared by every place that
// saves, counts or displays them. A rating doc made by "rate each season"
// carries three fields:
//   seasonRatings  { "1": 7, "2": 6 }   what the person actually rated
//   knownSeasons   [1, 2, 3, 4, 5]      the seasons that existed (and had aired)
//                                        when they started rating; a show is
//                                        "partial" while any of these is unrated
//   seasonRuntimes { "1": 420, ... }    minutes per known season, so watch
//                                        hours can be counted per season
// Ratings made before partial ratings existed have none of knownSeasons or
// seasonRuntimes and are always treated as fully rated.
//
// Seasons that air AFTER someone finished a show never turn it into a
// partial rating, because knownSeasons only ever grows by seasons the person
// rates themselves. The new-season nudge handles those instead.

const todayIso = () => new Date().toISOString().slice(0, 10);

// Accepts either TMDb's raw season objects (season_number, episode_count) or
// the camelCase ones services/tmdb.js builds (seasonNumber, episodeCount) and
// always hands back one shape. Specials (season 0), empty placeholder seasons
// and seasons that have not aired yet are dropped, so they can neither block a
// show from ever being "complete" nor add imaginary watch hours.
export function normalizeSeasons(raw) {
  const today = todayIso();
  return (raw || [])
    .map((s) => ({
      season_number: s.season_number ?? s.seasonNumber,
      episode_count: s.episode_count ?? s.episodeCount ?? 0,
      name: s.name || null,
      air_date: s.air_date ?? s.airDate ?? null,
      posterUrl: s.posterUrl ?? (s.poster_path ? `https://image.tmdb.org/t/p/w342${s.poster_path}` : null),
    }))
    .filter((s) => s.season_number > 0 && s.episode_count > 0)
    .filter((s) => !s.air_date || s.air_date <= today)
    .sort((a, b) => a.season_number - b.season_number);
}

// { knownSeasons, seasonRuntimes } for a list of normalized seasons, using the
// show's typical episode length (the same estimate the show's total runtime
// uses, see getTMDbDetails).
export function buildSeasonMeta(seasons, avgEpisodeMinutes = 42) {
  const knownSeasons = [];
  const seasonRuntimes = {};
  (seasons || []).forEach((s) => {
    knownSeasons.push(s.season_number);
    seasonRuntimes[String(s.season_number)] = Math.round(s.episode_count * avgEpisodeMinutes);
  });
  return { knownSeasons, seasonRuntimes };
}

export function ratedSeasonNumbers(rating) {
  return rating?.seasonRatings ? Object.keys(rating.seasonRatings).map(Number).sort((a, b) => a - b) : [];
}

// Known seasons the person has not rated yet (empty for anything that is not
// a per-season rating).
export function unratedKnownSeasons(rating) {
  if (!rating?.seasonRatings || !Array.isArray(rating.knownSeasons)) return [];
  const rated = new Set(ratedSeasonNumbers(rating));
  return rating.knownSeasons.map(Number).filter((n) => !rated.has(n)).sort((a, b) => a - b);
}

export function isPartialRating(rating) {
  return unratedKnownSeasons(rating).length > 0;
}

export function isFullyRated(rating) {
  return !isPartialRating(rating);
}

// { rated, total } for a progress bar or a "3/5" tag. Null for ratings that
// are not per-season.
export function seasonProgress(rating) {
  if (!rating?.seasonRatings || !Array.isArray(rating.knownSeasons)) return null;
  const known = new Set(rating.knownSeasons.map(Number));
  ratedSeasonNumbers(rating).forEach((n) => known.add(n));
  return { rated: ratedSeasonNumbers(rating).length, total: known.size };
}

// Minutes of watch time this rating accounts for. Per-season ratings count
// only the seasons actually rated. Anything else (a movie, a whole-show
// rating, or a rating from before per-season runtimes were stored) counts the
// title's full runtime, exactly as before.
export function countedRuntimeMinutes(rating, fullRuntimeMinutes) {
  if (rating?.seasonRatings && rating?.seasonRuntimes) {
    return ratedSeasonNumbers(rating).reduce((sum, n) => sum + (rating.seasonRuntimes[String(n)] || 0), 0);
  }
  return fullRuntimeMinutes || 0;
}

export function averageSeasonStars(seasonRatings) {
  const values = Object.values(seasonRatings || {}).filter((v) => typeof v === 'number');
  if (!values.length) return 0;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
}

// [1, 2, 3, 5] -> "S1-S3, S5". Runs of three or more collapse into a range, a
// pair stays spelled out ("S1, S2").
export function formatSeasonLabel(numbers) {
  const nums = [...new Set(numbers || [])].map(Number).sort((a, b) => a - b);
  const parts = [];
  let i = 0;
  while (i < nums.length) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j += 1;
    const len = j - i + 1;
    if (len >= 3) parts.push(`S${nums[i]}-S${nums[j]}`);
    else for (let k = i; k <= j; k += 1) parts.push(`S${nums[k]}`);
    i = j + 1;
  }
  return parts.join(', ');
}

// Combines what is already stored on a rating with a new set of season
// scores, the one place that merge is defined (db.editRating runs it inside
// its transaction, and the rating screen runs it for the optimistic update).
//   - scores are merged per season, so an older screen can never wipe a
//     season that was rated elsewhere
//   - knownSeasons for a brand new per-season rating is every season passed
//     in (anything left unrated makes it partial); for an existing one it
//     only grows by seasons that were just rated, so a season that aired
//     after the show was finished does not make it partial again
//   - a whole-show rating being switched to per-season counts as brand new
export function mergeSeasonRating({ oldRating, seasonRatings, seasonRuntimes, knownSeasons }) {
  const seasonal = !!oldRating?.seasonRatings;
  const oldRated = seasonal ? oldRating.seasonRatings : {};
  const merged = { ...oldRated, ...seasonRatings };
  const ratedKeys = Object.keys(merged).map(Number);
  let known;
  if (!seasonal) {
    known = [...(knownSeasons || []).map(Number), ...ratedKeys];
  } else {
    const newlyRated = Object.keys(merged).filter((k) => !(k in oldRated)).map(Number);
    const oldKnown = Array.isArray(oldRating.knownSeasons)
      ? oldRating.knownSeasons.map(Number)
      : Object.keys(oldRated).map(Number);
    known = [...oldKnown, ...newlyRated];
  }
  const mergedKnown = [...new Set(known)].sort((a, b) => a - b);
  const runtimes = {};
  mergedKnown.forEach((n) => {
    const k = String(n);
    runtimes[k] = seasonRuntimes?.[k] ?? oldRating?.seasonRuntimes?.[k] ?? 0;
  });
  return {
    seasonRatings: merged,
    knownSeasons: mergedKnown,
    seasonRuntimes: runtimes,
    stars: averageSeasonStars(merged),
  };
}
