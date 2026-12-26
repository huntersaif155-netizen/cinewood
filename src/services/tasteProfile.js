// Shared taste-profile engine.
//
// The idea: learn what someone likes the way a social feed does, from
// what they actually rate and save, not from an explicit "like this
// genre" toggle. Three signals feed it:
//   - Ratings, weighted by how STRONG the rating is (a 10/10 says far
//     more than a 6/10, see ratingStrength below) and how RECENT it is
//     (last month's taste outweighs three-year-old taste).
//   - Watchlist adds, a real but weaker signal: "interested enough to
//     save," with no star rating attached, so it nudges affinity up a
//     little without ever outweighing an actual rating.
//   - TMDb keywords ("psychological", "dysfunctional family", "heist",
//     "unreliable narrator", etc.), the same tags ContentDetailScreen's
//     "Tags" section already shows, tracked exactly like genre affinity,
//     just at a finer grain. Someone who rates five different "workplace
//     comedy" titles highly is a much sharper signal than "likes Comedy".
//
// This module only builds the profile (genre/tag/director affinity +
// dislike, from ratings + watchlist already in hand, no extra Firestore
// or TMDb reads beyond what the caller already fetched). It doesn't decide
// how any given screen uses it; Cfinder blends it with quiz intent,
// Home/Explore (a later phase) will use it more directly.
//
// No ML, no external API, a hand-tuned weighted-average model, same style
// recommendations.js already used for genre affinity, generalized to three
// dimensions and given a real, explicit negative signal.

import { isFullyRated } from './seasonRatings';

const RECENCY_HALF_LIFE_DAYS = 90; // a rating's pull on taste halves every ~3 months
const WATCHLIST_WEIGHT = 0.35; // watchlisting is real interest, but should never outweigh an actual rating
const MAX_TAGS_TRACKED = 60; // long-tail one-off keywords are noise, not signal, keep the profile small

function ratingDate(rating) {
  if (rating?.createdAt?.toDate) return rating.createdAt.toDate();
  if (rating?.createdAt?.seconds) return new Date(rating.createdAt.seconds * 1000);
  return null;
}

function recencyWeight(rating) {
  const date = ratingDate(rating);
  if (!date) return 0.7; // unknown age (legacy/imported ratings), moderately old
  const ageDays = (Date.now() - date.getTime()) / (1000 * 60 * 60 * 24);
  return Math.pow(0.5, Math.max(0, ageDays) / RECENCY_HALF_LIFE_DAYS);
}

// Turns a 1-10 star rating into a signed strength roughly in [-1, 1]. Not
// a straight line, a dead zone around 5-6 (a "fine, I guess" rating
// shouldn't teach the profile you love OR hate something) and a sharp
// pull at both extremes, so a 10 counts far more than an 8, and a 1 is a
// much stronger "avoid this" signal than a 4. This IS the "9-10 very
// strong, 7-8 positive, 5-6 neutral, 3-4 negative, 1-2 very strong
// negative" behavior, made explicit instead of an accidental side effect
// of averaging.
const STRENGTH_BY_STARS = { 1: -1, 2: -0.75, 3: -0.4, 4: -0.2, 5: -0.05, 6: 0.05, 7: 0.2, 8: 0.4, 9: 0.75, 10: 1 };
export function ratingStrength(stars) {
  return STRENGTH_BY_STARS[Math.round(stars)] ?? 0;
}

function bump(map, key, delta) {
  if (!key) return;
  map.set(key, (map.get(key) || 0) + delta);
}

// userRatings: [{ content, rating }], same shape getUserRatings already
// returns. watchlist: [{ contentId, ... }] with content resolved onto it
// the same way (caller's job, see cfinder.js for how it joins this from
// allContent it already has, no extra reads).
export function buildTasteProfile(userRatings, watchlist = []) {
  const genreScore = new Map();   // genre -> accumulated signed weight
  const genreWeight = new Map();  // genre -> accumulated |weight|, for normalizing
  const genreDislike = new Map();
  const tagScore = new Map();
  const tagWeight = new Map();
  const tagDislike = new Map();
  const directorScore = new Map();
  const directorWeight = new Map();
  const directorDislike = new Map();
  const mediaTypeCount = { movie: 0, tv: 0 };

  userRatings.forEach(({ content, rating }) => {
    if (!content) return;
    // A show with seasons still unrated does not shape the learned taste. It
    // still counts as seen below (ratedIds), so it is not recommended back.
    if (!isFullyRated(rating)) return;
    const stars = rating.stars || 0;
    const strength = ratingStrength(stars);
    const w = recencyWeight(rating);
    const signed = strength * w;
    const genres = content.genres || [];
    const tags = content.keywords || [];

    genres.forEach((g) => {
      bump(genreScore, g, signed);
      bump(genreWeight, g, w);
      if (strength < -0.15) bump(genreDislike, g, -signed);
    });
    tags.forEach((t) => {
      bump(tagScore, t, signed);
      bump(tagWeight, t, w);
      if (strength < -0.15) bump(tagDislike, t, -signed);
    });
    if (content.director) {
      bump(directorScore, content.director, signed);
      bump(directorWeight, content.director, w);
      if (strength < -0.15) bump(directorDislike, content.director, -signed);
    }
    if (content.mediaType === 'tv') mediaTypeCount.tv += 1;
    else mediaTypeCount.movie += 1;
  });

  // Watchlist: a flat, weaker positive nudge (no star rating to weight
  // by) for genres/tags/directors of anything saved but not yet rated,
  // rated titles already fully account for their own signal above, so
  // skip anything that's also been rated to avoid double-counting.
  const ratedIds = new Set(userRatings.map((r) => r.content?.id).filter(Boolean));
  watchlist.forEach((w) => {
    const content = w.content || w; // caller may pass either shape
    if (!content?.id || ratedIds.has(content.id)) return;
    (content.genres || []).forEach((g) => {
      bump(genreScore, g, WATCHLIST_WEIGHT);
      bump(genreWeight, g, WATCHLIST_WEIGHT);
    });
    (content.keywords || []).forEach((t) => {
      bump(tagScore, t, WATCHLIST_WEIGHT);
      bump(tagWeight, t, WATCHLIST_WEIGHT);
    });
    if (content.director) {
      bump(directorScore, content.director, WATCHLIST_WEIGHT);
      bump(directorWeight, content.director, WATCHLIST_WEIGHT);
    }
  });

  // log(1 + weight) so something rated/saved often outranks a single
  // outlier 10/10 you've only ever encountered once, same damping
  // recommendations.js already used for genre affinity.
  function normalize(scoreMap, weightMap, { cap } = {}) {
    const affinity = new Map();
    scoreMap.forEach((score, key) => {
      const weight = weightMap.get(key) || 1;
      const avgStrength = score / weight; // roughly -1..1
      affinity.set(key, avgStrength * Math.log(1 + weight));
    });
    let entries = [...affinity.entries()];
    // Keep only genuinely positive affinities in the ranked map, a
    // negative or ~zero average isn't "liked a little," it's not a
    // preference at all, and belongs in the dislike map instead.
    entries = entries.filter(([, v]) => v > 0);
    if (cap) entries = entries.sort((a, b) => b[1] - a[1]).slice(0, cap);
    const maxScore = entries.reduce((m, [, v]) => Math.max(m, v), 0);
    const out = new Map();
    entries.forEach(([key, v]) => out.set(key, maxScore > 0 ? v / maxScore : 0));
    return out;
  }

  const genreAffinity = normalize(genreScore, genreWeight);
  const tagAffinity = normalize(tagScore, tagWeight, { cap: MAX_TAGS_TRACKED });
  const directorAffinity = normalize(directorScore, directorWeight);

  // Dislike maps: normalize 0-1 the same way, so callers can weight a
  // dislike penalty on the same scale as an affinity boost.
  function normalizeDislike(dislikeMap) {
    const max = Math.max(0, ...dislikeMap.values());
    const out = new Map();
    if (max > 0) dislikeMap.forEach((v, k) => out.set(k, v / max));
    return out;
  }

  const totalMedia = mediaTypeCount.movie + mediaTypeCount.tv;
  const mediaTypePreference = totalMedia > 0
    ? { movie: mediaTypeCount.movie / totalMedia, tv: mediaTypeCount.tv / totalMedia }
    : { movie: 0.5, tv: 0.5 };

  return {
    genreAffinity, genreDislike: normalizeDislike(genreDislike),
    tagAffinity, tagDislike: normalizeDislike(tagDislike),
    directorAffinity, directorDislike: normalizeDislike(directorDislike),
    mediaTypePreference,
    ratedCount: userRatings.length,
  };
}

function avgOf(keys, map) {
  if (!keys || keys.length === 0) return 0;
  const scores = keys.map((k) => map.get(k) || 0);
  return scores.reduce((a, b) => a + b, 0) / scores.length;
}

// A single 0-1ish "how well does this title match this person's taste"
// score, blending genre + tag + director affinity. Tags get the most
// weight when present, they're the sharpest signal (see module comment)
// (but most titles don't have keyword data backfilled yet, see
// services/db.js updateContentTmdbMeta), so this degrades gracefully to
// genre+director alone rather than penalizing every title without tags.
export function tasteMatchScore(content, profile) {
  if (!profile) return 0;
  const genreScore = avgOf(content.genres, profile.genreAffinity);
  const directorScore = content.director ? (profile.directorAffinity.get(content.director) || 0) : 0;
  const tags = content.keywords || [];
  if (tags.length === 0) {
    return genreScore * 0.75 + directorScore * 0.25;
  }
  const tagScore = avgOf(tags, profile.tagAffinity);
  return tagScore * 0.5 + genreScore * 0.35 + directorScore * 0.15;
}

// How strongly this title overlaps with things the person has actively
// disliked, a penalty, not a negative score, so callers can subtract it
// rather than have it wash out a positive match.
export function tasteDislikePenalty(content, profile) {
  if (!profile) return 0;
  const genrePenalty = Math.max(0, ...(content.genres || []).map((g) => profile.genreDislike.get(g) || 0), 0);
  const tagPenalty = Math.max(0, ...(content.keywords || []).map((t) => profile.tagDislike.get(t) || 0), 0);
  const directorPenalty = content.director ? (profile.directorDislike.get(content.director) || 0) : 0;
  return Math.max(genrePenalty, tagPenalty, directorPenalty);
}
