import { normalizeSeasons } from './seasonRatings';

const TMDB_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMAGE = 'https://image.tmdb.org/t/p/w342';
const TMDB_BACKDROP = 'https://image.tmdb.org/t/p/w780';
const TMDB_PROFILE = 'https://image.tmdb.org/t/p/w185';

// Currently hardcoded directly (no backend proxy in front of it yet, that
// requires a Firebase Blaze plan). A ready-to-deploy proxy function
// (`tmdbProxy`) already sits in functions/index.js for when that upgrade
// happens, at that point, swap this for a fetch to that function instead
// and delete the token from here.
const TMDB_TOKEN =
  'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiI3OTM3OTA5ZmNhMDIzZGRjNjVlMjg5YTRhYjg5OWI0NCIsIm5iZiI6MTc4NTEwNzUzNS41NTEsInN1YiI6IjZhNjY5NDRmNzY5ZjcyZTczMjYzMzQ0MCIsInNjb3BlcyI6WyJhcGlfcmVhZCJdLCJ2ZXJzaW9uIjoxfQ.zJZbUZCHc2M5P6MEvkbqmhy0NxpbB6Ll82E6ZuDnNq4';

const HEADERS = { Authorization: `Bearer ${TMDB_TOKEN}` };

export const GENRE_MAP = {
  28: 'Action', 12: 'Adventure', 16: 'Animation', 35: 'Comedy',
  80: 'Crime', 99: 'Documentary', 18: 'Drama', 10751: 'Family',
  14: 'Fantasy', 36: 'History', 27: 'Horror', 10402: 'Music',
  9648: 'Mystery', 10749: 'Romance', 878: 'Sci-Fi', 10770: 'TV Movie',
  53: 'Thriller', 10752: 'War', 37: 'Western',
  10759: 'Action & Adventure', 10762: 'Kids', 10763: 'News',
  10764: 'Reality', 10765: 'Sci-Fi & Fantasy', 10766: 'Soap',
  10767: 'Talk', 10768: 'War & Politics',
};

// Shared minutes -> "Xh Ym" formatter, used for movie runtime and for the
// summed total runtime across every episode of every season of a show.
export function formatMinutes(totalMinutes) {
  if (!totalMinutes || totalMinutes <= 0) return null;
  const h = Math.floor(totalMinutes / 60);
  const m = Math.round(totalMinutes % 60);
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

async function tmdbFetch(path) {
  const res = await fetch(`${TMDB_BASE}${path}`, { headers: HEADERS });
  if (!res.ok) throw new Error(`TMDb ${res.status}`);
  return res.json();
}

function mapBasic(r) {
  const mediaType = r.media_type || (r.title ? 'movie' : 'tv');
  return {
    tmdbId: String(r.id),
    mediaType,
    name: mediaType === 'movie' ? r.title : r.name,
    year: mediaType === 'movie'
      ? r.release_date?.slice(0, 4) || null
      : r.first_air_date?.slice(0, 4) || null,
    overview: r.overview || null,
    posterUrl: r.poster_path ? `${TMDB_IMAGE}${r.poster_path}` : null,
    // Same trending/recommendations/search response already includes this,
    // no extra call. Only used by Home's hero card and the taste grid so far.
    backdropUrl: r.backdrop_path ? `${TMDB_BACKDROP}${r.backdrop_path}` : null,
    genres: (r.genre_ids || []).map((id) => GENRE_MAP[id]).filter(Boolean),
    tmdbRating: r.vote_average ? parseFloat(r.vote_average.toFixed(1)) : null,
    // How many people have actually voted on TMDb, the signal used to
    // rank search results (see searchTMDb below). Distinct from
    // `popularity`, which is a real-time "buzz" score (spikes with
    // today's views/trending activity) and can briefly put an obscure,
    // currently-trending title above a title that's actually far better
    // known, e.g. searching "the boy" surfacing a random animation ahead
    // of "The Boys" just because the animation had a popularity spike.
    // Vote count doesn't have that problem: it only grows, so the title
    // more people actually know consistently wins.
    voteCount: typeof r.vote_count === 'number' ? r.vote_count : 0,
    // TMDb's own popularity score, kept only as a tiebreaker now (see
    // voteCount above for why it's not the primary sort anymore).
    popularity: typeof r.popularity === 'number' ? r.popularity : 0,
  };
}

// Callers already debounce keystrokes (350ms) before calling this, so the
// API is never hit on every keypress. This cache handles the other half of
// the problem: retyping a query you already searched this session (e.g.
// backspacing back to "bat" after typing "batman") shouldn't re-fetch it.
const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000; // TMDb results don't change fast enough to need fresher than this
const SEARCH_CACHE_MAX_ENTRIES = 50; // small cap so a long session can't grow this unbounded
const searchCache = new Map(); // normalized query -> { data, ts }

export async function searchTMDb(query) {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const key = trimmed.toLowerCase();

  const cached = searchCache.get(key);
  if (cached && Date.now() - cached.ts < SEARCH_CACHE_TTL_MS) {
    return cached.data;
  }

  const data = await tmdbFetch(
    `/search/multi?query=${encodeURIComponent(trimmed)}&include_adult=false&language=en-US&page=1`
  );
  const results = (data.results || [])
    .filter((r) => r.media_type === 'movie' || r.media_type === 'tv')
    .map(mapBasic)
    // Most-voted first, TMDb's /search/multi order is relevance-ish and
    // its `popularity` field is a today's-buzz score, neither of which
    // reliably puts the title people actually mean at the top for a
    // partial query (a small currently-trending title could outrank a
    // globally well-known one). Total vote count is a stable "how well
    // known is this, overall" signal instead, so a search for "the boy"
    // surfaces "The Boys" (thousands of votes) ahead of some random
    // obscure title TMDb's own relevance ranked first. Popularity only
    // breaks ties between two titles with the same vote count.
    .sort((a, b) => (b.voteCount - a.voteCount) || (b.popularity - a.popularity));

  if (searchCache.size >= SEARCH_CACHE_MAX_ENTRIES) {
    searchCache.delete(searchCache.keys().next().value); // evict oldest (Map preserves insertion order)
  }
  searchCache.set(key, { data: results, ts: Date.now() });

  return results;
}

// Collections whose own NAME matches the query, e.g. searching "mission
// impossible" finds the "Mission: Impossible Collection" itself (TMDb's
// dedicated collection-search endpoint), independent of whichever
// individual entries also turn up in the regular title search above.
export async function searchTMDbCollections(query) {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const data = await tmdbFetch(`/search/collection?query=${encodeURIComponent(trimmed)}&language=en-US&page=1`);
  return (data.results || []).map((c) => ({
    collectionId: c.id,
    name: c.name,
    posterUrl: c.poster_path ? `${TMDB_IMAGE}${c.poster_path}` : null,
    backdropUrl: c.backdrop_path ? `${TMDB_BACKDROP}${c.backdrop_path}` : null,
  }));
}

// A collection's full title list, in chronological (release date) order,
// what the Franchise screen renders. Cached module-side like
// getCollectionMovieIds below, for the same reason (rating a second title
// from a franchise you already opened shouldn't re-fetch it).
const collectionDetailsCache = new Map();

export async function getCollectionDetails(collectionId) {
  const key = String(collectionId);
  if (collectionDetailsCache.has(key)) return collectionDetailsCache.get(key);
  const data = await tmdbFetch(`/collection/${collectionId}?language=en-US`);
  const parts = (data.parts || [])
    .map((p) => ({
      tmdbId: String(p.id),
      mediaType: 'movie',
      name: p.title,
      year: p.release_date?.slice(0, 4) || null,
      releaseDate: p.release_date || null,
      overview: p.overview || null,
      posterUrl: p.poster_path ? `${TMDB_IMAGE}${p.poster_path}` : null,
      backdropUrl: p.backdrop_path ? `${TMDB_BACKDROP}${p.backdrop_path}` : null,
      tmdbRating: p.vote_average ? parseFloat(p.vote_average.toFixed(1)) : null,
    }))
    // Chronological, not TMDb's default (release-order-ish but not
    // guaranteed), undated/unreleased entries sort to the end rather
    // than the start.
    .sort((a, b) => (a.releaseDate || '9999-99-99').localeCompare(b.releaseDate || '9999-99-99'));
  const result = {
    collectionId: data.id,
    name: data.name,
    overview: data.overview || null,
    posterUrl: data.poster_path ? `${TMDB_IMAGE}${data.poster_path}` : null,
    backdropUrl: data.backdrop_path ? `${TMDB_BACKDROP}${data.backdrop_path}` : null,
    parts,
  };
  collectionDetailsCache.set(key, result);
  return result;
}

const normalizeForMatch = (s) =>
  (s || '').toLowerCase().replace(/\bcollection\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

// Search, but with same-franchise titles folded into one "Franchise" card
// instead of cluttering the list as separate entries. A franchise card is
// only shown for a collection whose own name the query is actually about
// (so an unrelated loose TMDb match doesn't collapse things it shouldn't).
// If the query names one specific entry precisely (e.g. "Mission
// Impossible Rogue Nation", not just "Mission Impossible"), that entry is
// ALSO kept visible as its own card alongside the franchise card, so
// someone who already knows exactly which title they want doesn't have to
// go through the franchise screen to reach it.
async function searchGroupedRaw(query) {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const [titles, collections] = await Promise.all([
    searchTMDb(trimmed),
    searchTMDbCollections(trimmed).catch(() => []),
  ]);
  if (collections.length === 0) return byRank(trimmed, titles);

  const queryNorm = normalizeForMatch(trimmed);
  const relevant = collections.filter((c) => {
    const cNorm = normalizeForMatch(c.name);
    return cNorm.length > 0 && (cNorm.includes(queryNorm) || queryNorm.includes(cNorm));
  });
  if (relevant.length === 0) return byRank(trimmed, titles);

  const collapsedIds = new Set();
  const keepVisibleIds = new Set();
  titles.forEach((t) => {
    if (t.mediaType !== 'movie') return; // collections are movie-only on TMDb
    const tNorm = normalizeForMatch(t.name);
    const owner = relevant.find((c) => {
      const cNorm = normalizeForMatch(c.name);
      return tNorm.startsWith(cNorm) || cNorm.startsWith(tNorm);
    });
    if (!owner) return;
    collapsedIds.add(t.tmdbId);
    const cNorm = normalizeForMatch(owner.name);
    const extraWords = queryNorm.startsWith(cNorm) ? queryNorm.slice(cNorm.length).trim() : '';
    if (extraWords && tNorm.includes(extraWords)) keepVisibleIds.add(t.tmdbId);
  });

  const franchiseCards = relevant.map((c) => ({
    tmdbId: `collection-${c.collectionId}`,
    isFranchise: true,
    collectionId: c.collectionId,
    name: c.name,
    posterUrl: c.posterUrl,
    backdropUrl: c.backdropUrl,
  }));
  const remaining = titles.filter((t) => !collapsedIds.has(t.tmdbId) || keepVisibleIds.has(t.tmdbId));
  // Franchises and titles share one list, ordered by how well known each is.
  // A franchise is as popular as its most popular film in these results.
  const cardScores = franchiseCards.map((card) => {
    const name = normalizeForMatch(card.name);
    const members = titles.filter((t) => t.mediaType === 'movie' && normalizeForMatch(t.name).startsWith(name));
    const best = members.reduce((max, t) => Math.max(max, fame(t)), 0);
    return { item: card, score: best ? best + matchBonus(queryNorm, name) + 0.01 : 0 };
  });
  return [...cardScores, ...remaining.map((item) => ({ item, score: rank(queryNorm, item) }))]
    .sort((x, y) => y.score - x.score)
    .map((entry) => entry.item);
}

// --- Ranking and typo tolerance ---
const fame = (t) => Math.log10((t.voteCount || 0) + 1) + 0.5 * Math.log10((t.popularity || 0) + 1);
const matchBonus = (q, name) => (name === q ? 2 : name.startsWith(q) ? 1 : 0);
const rank = (q, t) => fame(t) + matchBonus(q, normalizeForMatch(t.name));
const byRank = (query, list) => {
  const q = normalizeForMatch(query);
  return [...list].sort((a, b) => rank(q, b) - rank(q, a));
};

// 1 means identical. Counts swapped letters as a single typo.
function similarity(a, b) {
  if (!a || !b) return 0;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j += 1) d[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return 1 - d[a.length][b.length] / Math.max(a.length, b.length);
}

// The best known movies and shows, fetched once per session and only when a
// search looks misspelled.
let popularIndex = null;
function getPopularIndex() {
  if (!popularIndex) {
    const pages = ['movie', 'tv'].flatMap((type) => [1, 2, 3, 4, 5].map((page) =>
      tmdbFetch(`/discover/${type}?sort_by=vote_count.desc&include_adult=false&language=en-US&page=${page}`)
        .then((data) => (data.results || []).map((r) => mapBasic({ ...r, media_type: type })))
        .catch(() => [])));
    popularIndex = Promise.all(pages).then((lists) => lists.flat());
  }
  return popularIndex;
}

// Returns { results, correctedTo }. correctedTo is set when the query looked
// like a typo and a well known title was close enough.
export async function smartSearch(query) {
  const q = normalizeForMatch(query);
  const results = await searchGroupedRaw(query);
  const looksRight = results.some((r) => {
    const name = normalizeForMatch(r.name);
    return (name.includes(q) && fame(r) > 2) || similarity(q, name) >= 0.95;
  });
  if (looksRight || q.length < 4) return { results, correctedTo: null };

  const words = q.split(' ').filter((w) => w.length >= 4 && w !== 'the');
  const extra = await Promise.all(words.slice(0, 2).map((w) => searchTMDb(w).catch(() => [])));
  const pool = [...(await getPopularIndex()), ...extra.flat()];
  let best = null;
  pool.forEach((item) => {
    const score = similarity(q, normalizeForMatch(item.name));
    if (score >= 0.7 && (!best || score > best.score || (score === best.score && fame(item) > fame(best.item)))) {
      best = { item, score };
    }
  });
  if (!best || normalizeForMatch(best.item.name) === q) return { results, correctedTo: null };
  const fixed = await searchGroupedRaw(best.item.name);
  const seen = new Set(fixed.map((r) => r.tmdbId));
  return { results: [...fixed, ...results.filter((r) => !seen.has(r.tmdbId))], correctedTo: best.item.name };
}

export async function searchTMDbGrouped(query) {
  return searchGroupedRaw(query);
}

// Trending across movies & TV this week, good for a "what's popular" browse view.
export async function getTrending() {
  const data = await tmdbFetch(`/trending/all/week?language=en-US`);
  return (data.results || [])
    .filter((r) => r.media_type === 'movie' || r.media_type === 'tv')
    .map(mapBasic);
}
// Lightweight "similar to this title" fetch, used for the Home Recommendations row.
export async function getTMDbRecommendations(tmdbId, mediaType = 'movie') {
  const type = mediaType === 'tv' ? 'tv' : 'movie';
  try {
    const data = await tmdbFetch(`/${type}/${tmdbId}/recommendations?language=en-US`);
    return (data.results || [])
      .filter((r) => r.poster_path)
      .slice(0, 12)
      .map((r) => mapBasic({ ...r, media_type: type }));
  } catch {
    return [];
  }
}

// Just the season list, for openRateFlow's on-demand check (see
// ContentDetailScreen/ChatContentCard/CfinderResultCard), which can't
// wait on the full getTMDbDetails call finishing first, and, as
// importantly, can't trust a locally-stored mediaType field to always
// correctly say 'tv'. Always hits the /tv endpoint and lets the response
// itself be the answer: a real movie ID 404s here (caught below, returns
// empty), which is a safer source of truth than a field that turned out
// not to reliably agree with what the content actually is.
export async function getTMDbSeasons(tmdbId) {
  try {
    const details = await tmdbFetch(`/tv/${tmdbId}?language=en-US`);
    return details.seasons || [];
  } catch {
    return [];
  }
}

// Season list plus the show's typical episode length, for rating flows that
// need to work out watch time per season. Seasons come back already
// normalized (see normalizeSeasons): no specials, no empty or unaired seasons.
export async function getTMDbSeasonInfo(tmdbId) {
  try {
    const details = await tmdbFetch(`/tv/${tmdbId}?language=en-US`);
    return {
      seasons: normalizeSeasons(details.seasons),
      avgEpisodeMinutes: details.episode_run_time?.[0] || 42,
    };
  } catch {
    return { seasons: [], avgEpisodeMinutes: 42 };
  }
}

// Just the backdrop image, for backfilling older content docs that
// predate backdropUrl being stored (see recomputeHeroBackdrop in
// services/recommendations.js). One lightweight call, not the full
// getTMDbDetails below (which fetches videos/credits/keywords/etc. in
// parallel, massive overkill for a single image URL).
export async function getTMDbBackdrop(tmdbId, mediaType = 'movie') {
  const type = mediaType === 'tv' ? 'tv' : 'movie';
  try {
    const details = await tmdbFetch(`/${type}/${tmdbId}?language=en-US`);
    return details.backdrop_path ? `${TMDB_BACKDROP}${details.backdrop_path}` : null;
  } catch {
    return null;
  }
}

// Full details: videos (trailer), credits (cast), runtime, tagline, backdrop,
// content rating, keywords, recommendations, and a photo gallery.
export async function getTMDbDetails(tmdbId, mediaType = 'movie') {
  const type = mediaType === 'tv' ? 'tv' : 'movie';
  const certPath = type === 'movie'
    ? `/movie/${tmdbId}/release_dates`
    : `/tv/${tmdbId}/content_ratings`;

  try {
    const [details, videos, credits, keywordsRes, certRes, recsRes, imagesRes] = await Promise.all([
      tmdbFetch(`/${type}/${tmdbId}?language=en-US`),
      tmdbFetch(`/${type}/${tmdbId}/videos?language=en-US`),
      tmdbFetch(`/${type}/${tmdbId}/credits?language=en-US`),
      tmdbFetch(`/${type}/${tmdbId}/keywords`).catch(() => ({})),
      tmdbFetch(certPath).catch(() => null),
      tmdbFetch(`/${type}/${tmdbId}/recommendations?language=en-US`).catch(() => null),
      tmdbFetch(`/${type}/${tmdbId}/images`).catch(() => null),
    ]);

    const allVideos = videos.results || [];
    const trailer =
      allVideos.find((v) => v.type === 'Trailer' && v.site === 'YouTube' && v.official) ||
      allVideos.find((v) => v.type === 'Trailer' && v.site === 'YouTube') ||
      allVideos.find((v) => v.site === 'YouTube');

    const cast = (credits.cast || [])
      .slice(0, 12)
      .map((p) => ({
        id: p.id,
        name: p.name,
        character: p.character || '',
        profileUrl: p.profile_path ? `${TMDB_PROFILE}${p.profile_path}` : null,
      }));

    let runtimeLabel = null;
    let runtimeMinutes = null;
    if (type === 'movie' && details.runtime) {
      runtimeMinutes = details.runtime;
      runtimeLabel = formatMinutes(runtimeMinutes);
    } else if (type === 'tv') {
      const parts = [];
      if (details.number_of_seasons) parts.push(`${details.number_of_seasons} Season${details.number_of_seasons !== 1 ? 's' : ''}`);
      if (details.number_of_episodes) parts.push(`${details.number_of_episodes} Ep${details.number_of_episodes !== 1 ? 's' : ''}`);

      if (details.number_of_episodes) {
        // Total watch time summed across every episode of every season,
        // TMDb doesn't give per-episode runtime cheaply for the whole
        // series in one call, so this uses the show's typical episode
        // length (episode_run_time[0], falling back to a 42-minute
        // network-drama average) times the episode count. Good enough to
        // tell someone "this is roughly a Xh watch", and it's what gets
        // stored as the content's runtimeMinutes for the "hours watched"
        // stat elsewhere in the app.
        const avgEpisodeLength = details.episode_run_time?.[0] || 42;
        runtimeMinutes = details.number_of_episodes * avgEpisodeLength;
        const totalLabel = formatMinutes(runtimeMinutes);
        if (totalLabel) parts.push(`${totalLabel} total`);
      }

      runtimeLabel = parts.join(' · ') || null;
    }

    // Keep the TMDb keyword id alongside its name so the UI can turn a tag
    // into a working "browse by this tag" filter (TMDb's discover endpoint
    // filters by keyword id, not by name).
    const keywords = (keywordsRes.keywords || keywordsRes.results || [])
      .slice(0, 10)
      .map((k) => ({ id: k.id, name: k.name }));

    let contentRating = null;
    if (certRes) {
      const entries = certRes.results || [];
      const us = entries.find((e) => e.iso_3166_1 === 'US');
      const pick = us || entries[0];
      if (type === 'movie') {
        contentRating = pick?.release_dates?.find((d) => d.certification)?.certification || null;
      } else {
        contentRating = pick?.rating || null;
      }
    }

    const recommendations = (recsRes?.results || [])
      .filter((r) => r.poster_path)
      .slice(0, 12)
      .map((r) => mapBasic({ ...r, media_type: type }));

    const images = imagesRes
      ? [...(imagesRes.backdrops || []), ...(imagesRes.posters || [])]
          .slice(0, 15)
          .map((img) => `${TMDB_BACKDROP}${img.file_path}`)
      : [];

    // TV only, the season list itself (names, episode counts, poster) is
    // already in the main details payload; actual per-episode data (titles,
    // air dates, stills) is a separate call per season, done lazily by
    // getTVSeasonEpisodes() only when the user picks a season, so we don't
    // fetch N seasons' worth of episodes for a show they're just glancing at.
    const seasons = type === 'tv'
      ? (details.seasons || [])
          .filter((s) => s.season_number > 0 && s.episode_count > 0) // drop "Specials" (0) and empty placeholder seasons
          .sort((a, b) => a.season_number - b.season_number)
          .map((s) => ({
            seasonNumber: s.season_number,
            name: s.name,
            episodeCount: s.episode_count,
            airDate: s.air_date || null,
            posterUrl: s.poster_path ? `${TMDB_IMAGE}${s.poster_path}` : null,
          }))
      : [];

    // --- v2 badge-system metadata (Franchise Fanatic, World Traveler,
    // Foreign Territory, Director's Cut/Auteur, Hidden Gem Hunter) ---
    // All straight off the same `details`/`credits` payload already
    // fetched above, no extra requests.
    const collectionId = details.belongs_to_collection?.id ?? null;
    const collectionName = details.belongs_to_collection?.name ?? null;

    // Movies: TMDb's own crew "Director" job title. TV shows don't have a
    // single per-show director (it varies per episode), `created_by` is
    // the closest equivalent TMDb exposes at the show level, so that's
    // used as the "director" signal for Director's Cut/Auteur on TV.
    const directorCrew = type === 'movie'
      ? (credits.crew || []).find((c) => c.job === 'Director')
      : null;
    const director = type === 'movie'
      ? directorCrew?.name || null
      : (details.created_by || [])[0]?.name || null;
    // Person id alongside the name, used only for the Follow button on
    // ContentDetailScreen (live TMDb data, not persisted to the content
    // doc like `director` itself is, so no Firestore rules/schema change
    // needed for this). TV's created_by entries carry an `id` too.
    const directorId = type === 'movie'
      ? directorCrew?.id ?? null
      : (details.created_by || [])[0]?.id ?? null;
    const directorProfileUrl = type === 'movie' && directorCrew?.profile_path
      ? `${TMDB_IMAGE}${directorCrew.profile_path}`
      : null;

    return {
      trailerKey: trailer?.key || null,
      trailerName: trailer?.name || null,
      cast,
      runtimeLabel,
      runtimeMinutes,
      tagline: details.tagline || null,
      status: details.status || null,
      tmdbRating: details.vote_average ? parseFloat(details.vote_average.toFixed(1)) : null,
      tmdbVotes: details.vote_count || null,
      popularity: details.popularity ?? null,
      releaseDate: details.release_date || details.first_air_date || null,
      backdropUrl: details.backdrop_path ? `${TMDB_BACKDROP}${details.backdrop_path}` : null,
      originalLanguage: (details.original_language || '').toUpperCase(),
      homepage: details.homepage || null,
      contentRating,
      keywords,
      recommendations,
      images,
      seasons,
      // Typical episode length, so per-season watch time can be worked out
      // the same way the show's total runtime is (see above).
      avgEpisodeMinutes: type === 'tv' ? (details.episode_run_time?.[0] || 42) : null,
      collectionId,
      collectionName,
      director,
      directorId,
      directorProfileUrl,
    };
  } catch {
    return null;
  }
}

// Franchise Fanatic / Series Completionist, a TMDb collection's full movie
// list, cached module-side so rating a second title from the same
// collection (or checking completion) never re-fetches it. Never stored in
// Firestore (would be "huge TMDb responses" per the spec), this cache is
// purely in-memory for the current app session; badges.js's
// franchiseCompletions only ever persists the tiny "complete: true" fact,
// not the collection contents themselves.
const collectionCache = new Map(); // collectionId -> number[] of TMDb movie ids

export async function getCollectionMovieIds(collectionId) {
  const key = String(collectionId);
  if (collectionCache.has(key)) return collectionCache.get(key);
  try {
    const data = await tmdbFetch(`/collection/${collectionId}?language=en-US`);
    const ids = (data.parts || []).map((p) => p.id).filter(Boolean);
    collectionCache.set(key, ids);
    return ids;
  } catch {
    return [];
  }
}

// Episodes for one season of a TV show, titles, air dates, overview, still
// image, and TMDB's per-episode rating. Fetched lazily per season (see
// `seasons` on getTMDbDetails) rather than eagerly for every season, since
// a show can have 20+ seasons and most viewers only ever look at one or two.
const SEASON_CACHE_MAX_ENTRIES = 30;
const seasonCache = new Map(); // `${tmdbId}:${seasonNumber}` -> episodes array

export async function getTVSeasonEpisodes(tmdbId, seasonNumber) {
  const key = `${tmdbId}:${seasonNumber}`;
  if (seasonCache.has(key)) return seasonCache.get(key);

  try {
    const data = await tmdbFetch(`/tv/${tmdbId}/season/${seasonNumber}?language=en-US`);
    const episodes = (data.episodes || []).map((e) => ({
      id: e.id,
      episodeNumber: e.episode_number,
      name: e.name || `Episode ${e.episode_number}`,
      overview: e.overview || null,
      airDate: e.air_date || null,
      stillUrl: e.still_path ? `${TMDB_BACKDROP}${e.still_path}` : null,
      runtime: e.runtime || null,
      tmdbRating: e.vote_average ? parseFloat(e.vote_average.toFixed(1)) : null,
    }));

    if (seasonCache.size >= SEASON_CACHE_MAX_ENTRIES) {
      seasonCache.delete(seasonCache.keys().next().value);
    }
    seasonCache.set(key, episodes);
    return episodes;
  } catch {
    return [];
  }
}

// ─── IMDb import matching ─────────────────────────────────────────────────────

// Resolves a TMDb match using an IMDb id, the most reliable signal from
// IMDb's own CSV export (the "Const" column, e.g. "tt0111161").
export async function findByImdbId(imdbId, mediaTypeHint = 'movie') {
  if (!imdbId) return null;
  const data = await tmdbFetch(`/find/${imdbId}?external_source=imdb_id`);
  const movieHit = data.movie_results?.[0];
  const tvHit = data.tv_results?.[0];

  // Prefer whichever list matches IMDb's title-type hint; fall back to
  // whichever list actually has a result (the hint can be wrong for edge
  // cases like TV movies or shorts).
  if (mediaTypeHint === 'tv' && tvHit) return mapBasic({ ...tvHit, media_type: 'tv' });
  if (mediaTypeHint !== 'tv' && movieHit) return mapBasic({ ...movieHit, media_type: 'movie' });
  if (movieHit) return mapBasic({ ...movieHit, media_type: 'movie' });
  if (tvHit) return mapBasic({ ...tvHit, media_type: 'tv' });
  return null;
}

// Fallback for rows with no usable IMDb id: searches TMDb by title (+ year,
// when available) and picks the closest match. A year match is preferred
// but not required, since IMDb and TMDb sometimes disagree by a year on
// festival-vs-wide release dates.
export async function findBestTitleMatch(title, year, mediaTypeHint = 'movie') {
  if (!title) return null;
  const type = mediaTypeHint === 'tv' ? 'tv' : 'movie';
  const yearParam = type === 'movie' ? 'primary_release_year' : 'first_air_date_year';
  const query = `query=${encodeURIComponent(title)}`;

  const withYear = year
    ? await tmdbFetch(`/search/${type}?${query}&${yearParam}=${year}&include_adult=false&language=en-US`).catch(() => null)
    : null;
  let results = withYear?.results || [];

  if (!results.length) {
    const noYear = await tmdbFetch(`/search/${type}?${query}&include_adult=false&language=en-US`).catch(() => null);
    results = noYear?.results || [];
  }
  if (!results.length) return null;

  let best = results[0];
  if (year) {
    const closest = results.reduce((acc, r) => {
      const rYear = Number((type === 'movie' ? r.release_date : r.first_air_date)?.slice(0, 4));
      if (!rYear) return acc;
      const diff = Math.abs(rYear - year);
      if (!acc || diff < acc.diff) return { r, diff };
      return acc;
    }, null);
    if (closest && closest.diff <= 1) best = closest.r;
  }

  return mapBasic({ ...best, media_type: type });
}

// Lightweight runtime-only fetch (a single call, not the 7-way Promise.all
// getTMDbDetails does), used by the IMDb import so freshly-imported titles
// count toward "hours watched" immediately, instead of only after you open
// each title's page individually.
export async function getRuntimeMinutes(tmdbId, mediaType = 'movie') {
  const type = mediaType === 'tv' ? 'tv' : 'movie';
  try {
    const details = await tmdbFetch(`/${type}/${tmdbId}?language=en-US`);
    if (type === 'movie') return details.runtime || null;
    if (details.number_of_episodes) {
      const avgEpisodeLength = details.episode_run_time?.[0] || 42;
      return details.number_of_episodes * avgEpisodeLength;
    }
    return null;
  } catch {
    return null;
  }
}

// A person's combined movie + TV credits, for the "more from this actor"
// screen opened by tapping a cast member. Sorted by popularity so the
// titles someone's actually likely to recognize show up first, and capped
// to keep the grid reasonable for prolific actors with hundreds of credits.
export async function getPersonCredits(personId) {
  const data = await tmdbFetch(`/person/${personId}/combined_credits`);
  const seen = new Set();
  return (data.cast || [])
    .filter((r) => (r.media_type === 'movie' || r.media_type === 'tv') && r.poster_path)
    .filter((r) => {
      if (seen.has(r.id)) return false;
      seen.add(r.id);
      return true;
    })
    .sort((a, b) => (b.popularity || 0) - (a.popularity || 0))
    .slice(0, 60)
    .map(mapBasic);
}

// ─── Person profile (cast peek and Actor screen) ─────────────────────────────
// One fetch pair per person, shared by the long-press peek and the full
// profile screen so opening the profile right after the peek costs nothing.
// The in-flight promise itself is cached, so two callers asking at the same
// moment still make a single pair of requests.
const PERSON_NOISE_GENRES = new Set([10767, 10763]); // Talk and News appearances are not "titles featured in"
const personProfileCache = new Map();

const round1 = (n) => Math.round(n * 10) / 10;

function personAge(birthday, deathday) {
  if (!birthday) return null;
  const born = new Date(birthday);
  if (Number.isNaN(born.getTime())) return null;
  const end = deathday ? new Date(deathday) : new Date();
  let age = end.getFullYear() - born.getFullYear();
  const beforeBirthday = end.getMonth() < born.getMonth()
    || (end.getMonth() === born.getMonth() && end.getDate() < born.getDate());
  if (beforeBirthday) age -= 1;
  return age >= 0 ? age : null;
}

function buildPersonProfile(details, creditsData, department) {
  const isDirector = department === 'Directing';
  const raw = isDirector
    ? (creditsData.crew || []).filter((r) => r.job === 'Director')
    : (creditsData.cast || []);

  const seen = new Set();
  const all = raw
    .filter((r) => r.media_type === 'movie' || r.media_type === 'tv')
    .filter((r) => !(r.genre_ids || []).some((g) => PERSON_NOISE_GENRES.has(g)))
    .filter((r) => !/archive footage/i.test(r.character || ''))
    .filter((r) => (r.media_type === 'movie' ? r.release_date : r.first_air_date))
    .filter((r) => {
      const key = `${r.media_type}-${r.id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((r) => ({
      ...mapBasic(r),
      character: r.character || null,
      order: typeof r.order === 'number' ? r.order : null,
      releaseDate: (r.media_type === 'movie' ? r.release_date : r.first_air_date) || null,
    }));

  // Titles that are not out yet still belong in the filmography grid, but
  // they should not inflate "titles featured in".
  const today = new Date().toISOString().slice(0, 10);
  const released = all.filter((c) => c.releaseDate <= today);

  const years = released.map((c) => Number(c.year)).filter(Boolean);
  const voted = released.filter((c) => c.voteCount >= 50 && c.tmdbRating);

  // Top titles: ranked by how many people have voted on TMDb (the same
  // "actually well known" signal search uses), with popularity as the
  // tiebreaker. Bit parts in huge films would otherwise dominate, so
  // billed leads (first ten in the cast order) are preferred whenever
  // there are enough of them to fill five slots.
  const withPoster = released.filter((c) => c.posterUrl);
  const leads = isDirector ? withPoster : withPoster.filter((c) => c.order == null || c.order < 10);
  const pool = leads.length >= 5 ? leads : withPoster;
  const topTitles = [...pool]
    .sort((a, b) => (b.voteCount - a.voteCount) || (b.popularity - a.popularity))
    .slice(0, 5);

  const grid = all
    .filter((c) => c.posterUrl)
    .sort((a, b) => (b.popularity || 0) - (a.popularity || 0))
    .slice(0, 60);

  return {
    details: {
      name: details?.name || null,
      bio: (details?.biography || '').trim() || null,
      birthday: details?.birthday || null,
      deathday: details?.deathday || null,
      age: personAge(details?.birthday, details?.deathday),
      birthplace: details?.place_of_birth || null,
      department: details?.known_for_department || null,
      profileUrl: details?.profile_path ? `${TMDB_PROFILE}${details.profile_path}` : null,
    },
    stats: {
      total: released.length,
      movies: released.filter((c) => c.mediaType === 'movie').length,
      shows: released.filter((c) => c.mediaType === 'tv').length,
      firstYear: years.length ? Math.min(...years) : null,
      lastYear: years.length ? Math.max(...years) : null,
      avgRating: voted.length >= 3 ? round1(voted.reduce((sum, c) => sum + c.tmdbRating, 0) / voted.length) : null,
    },
    topTitles,
    grid,
    // Just enough to count "titles you have rated" without shipping the
    // whole credit objects around.
    refs: released.map((c) => ({ mediaType: c.mediaType, tmdbId: c.tmdbId })),
  };
}

export function getPersonProfile(personId, department = 'Acting') {
  const key = `${personId}:${department}`;
  if (personProfileCache.has(key)) return personProfileCache.get(key);
  const promise = Promise.all([
    // The details call is a bonus (bio, age, birthplace). If it fails the
    // credits-based stats should still show.
    tmdbFetch(`/person/${personId}`).catch(() => null),
    tmdbFetch(`/person/${personId}/combined_credits`),
  ])
    .then(([details, credits]) => buildPersonProfile(details, credits, department))
    .catch((err) => {
      personProfileCache.delete(key); // do not cache a failure
      throw err;
    });
  personProfileCache.set(key, promise);
  return promise;
}

// People search (actors, directors, etc), used by the follow entry points
// on search (Home/Explore/TMDbSearchScreen). Kept as its own function
// rather than folded into searchTMDb()/multi search: that function
// deliberately filters multi-search down to movie/tv only for its
// existing callers, and mapBasic() only knows how to shape a movie/TV
// result, not a person one.
export async function searchTMDbPeople(query) {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const data = await tmdbFetch(`/search/person?query=${encodeURIComponent(trimmed)}&include_adult=false&language=en-US&page=1`);
  return (data.results || [])
    .filter((p) => p.known_for_department === 'Acting' || p.known_for_department === 'Directing')
    .sort((a, b) => (b.popularity || 0) - (a.popularity || 0))
    .slice(0, 10)
    .map((p) => ({
      personId: p.id,
      name: p.name,
      profileUrl: p.profile_path ? `${TMDB_IMAGE}${p.profile_path}` : null,
      department: p.known_for_department || null,
    }));
}

// "New from people you follow", ONE discover call per media type across
// ALL followed people at once (TMDb's `with_people` accepts a pipe-
// separated OR list), instead of fetching each followed person's full
// credits individually and merging client-side. That alternative would be
// O(followed people) TMDb calls every time this loads; this is always
// exactly 2, regardless of whether someone follows 3 people or 300, and
// per TMDb docs, discover's OR-list only reliably resolves the first ~30
// ids, hence the cap below (most-recently-followed 30, chosen by the
// caller since this function only sees the ids it's given).
const NEW_FROM_FOLLOWED_WINDOW_DAYS = 120;

export async function getNewFromFollowedPeople(personIds) {
  const ids = personIds.slice(0, 30);
  if (ids.length === 0) return [];
  const peopleParam = ids.join('|');
  const today = new Date();
  const windowStart = new Date(today.getTime() - NEW_FROM_FOLLOWED_WINDOW_DAYS * 86400000);
  const fmt = (d) => d.toISOString().slice(0, 10);

  const [movieRes, tvRes] = await Promise.all([
    tmdbFetch(
      `/discover/movie?with_people=${peopleParam}&sort_by=primary_release_date.desc`
      + `&primary_release_date.gte=${fmt(windowStart)}&include_adult=false&language=en-US&page=1`
    ).catch(() => null),
    tmdbFetch(
      `/discover/tv?with_people=${peopleParam}&sort_by=first_air_date.desc`
      + `&first_air_date.gte=${fmt(windowStart)}&include_adult=false&language=en-US&page=1`
    ).catch(() => null),
  ]);

  const merged = [
    ...(movieRes?.results || []).map((r) => mapBasic({ ...r, media_type: 'movie' })),
    ...(tvRes?.results || []).map((r) => mapBasic({ ...r, media_type: 'tv' })),
  ].filter((r) => r.posterUrl);

  const seen = new Set();
  return merged
    .filter((r) => (seen.has(r.tmdbId) ? false : (seen.add(r.tmdbId), true)))
    .sort((a, b) => (b.year || 0) - (a.year || 0))
    .slice(0, 20);
}

// ─── Explore screen support ──────────────────────────────────────────────────

export const MOVIE_GENRES = [
  { id: 28, name: 'Action' }, { id: 12, name: 'Adventure' }, { id: 16, name: 'Animation' },
  { id: 35, name: 'Comedy' }, { id: 80, name: 'Crime' }, { id: 99, name: 'Documentary' },
  { id: 18, name: 'Drama' }, { id: 10751, name: 'Family' }, { id: 14, name: 'Fantasy' },
  { id: 36, name: 'History' }, { id: 27, name: 'Horror' }, { id: 10402, name: 'Music' },
  { id: 9648, name: 'Mystery' }, { id: 10749, name: 'Romance' }, { id: 878, name: 'Sci-Fi' },
  { id: 53, name: 'Thriller' }, { id: 10752, name: 'War' }, { id: 37, name: 'Western' },
];

export const TV_GENRES = [
  { id: 10759, name: 'Action & Adventure' }, { id: 16, name: 'Animation' }, { id: 35, name: 'Comedy' },
  { id: 80, name: 'Crime' }, { id: 99, name: 'Documentary' }, { id: 18, name: 'Drama' },
  { id: 10751, name: 'Family' }, { id: 9648, name: 'Mystery' }, { id: 10765, name: 'Sci-Fi & Fantasy' },
  { id: 10768, name: 'War & Politics' }, { id: 37, name: 'Western' },
];

export const SORT_OPTIONS = [
  { value: 'popularity.desc', label: 'Most Popular' },
  { value: 'vote_average.desc', label: 'Highest Rated' },
  { value: 'primary_release_date.desc', label: 'Newest' },
  { value: 'primary_release_date.asc', label: 'Oldest' },
];

// Movie/TV-specific trending (separate from the mixed getTrending() above)
export async function getTrendingByType(mediaType = 'movie', page = 1) {
  const type = mediaType === 'tv' ? 'tv' : 'movie';
  const data = await tmdbFetch(`/trending/${type}/week?language=en-US&page=${page}`);
  return {
    results: (data.results || []).map((r) => mapBasic({ ...r, media_type: type })),
    totalPages: data.total_pages || 1,
  };
}

// Quick browse lists: popular, top_rated, upcoming, now_playing (movie only),
// airing_today / on_the_air (tv only)
export async function getQuickList(listName, mediaType = 'movie', page = 1) {
  const type = mediaType === 'tv' ? 'tv' : 'movie';
  const paths = {
    popular: `/${type}/popular`,
    top_rated: `/${type}/top_rated`,
    upcoming: `/movie/upcoming`,
    now_playing: `/movie/now_playing`,
    airing_today: `/tv/airing_today`,
    on_the_air: `/tv/on_the_air`,
  };
  const path = paths[listName] || `/${type}/popular`;
  const data = await tmdbFetch(`${path}?language=en-US&page=${page}`);
  return {
    results: (data.results || []).map((r) => mapBasic({ ...r, media_type: type })),
    totalPages: data.total_pages || 1,
  };
}

// Filtered discovery: genres, year, min rating, sort, original language.
// Adult content is always excluded.
export async function discoverTMDb({
  mediaType = 'movie', genres = [], year, minRating, sortBy = 'popularity.desc', language, keywordId, page = 1,
} = {}) {
  const type = mediaType === 'tv' ? 'tv' : 'movie';
  const params = new URLSearchParams();
  params.set('include_adult', 'false');
  params.set('language', 'en-US');
  params.set('sort_by', sortBy);
  params.set('page', String(page));
  params.set('vote_count.gte', '20');
  if (genres.length > 0) params.set('with_genres', genres.join(','));
  if (year) params.set(type === 'movie' ? 'primary_release_year' : 'first_air_date_year', String(year));
  if (minRating) params.set('vote_average.gte', String(minRating));
  if (language) params.set('with_original_language', language);
  if (keywordId) params.set('with_keywords', String(keywordId));

  const data = await tmdbFetch(`/discover/${type}?${params.toString()}`);
  return {
    results: (data.results || []).map((r) => mapBasic({ ...r, media_type: type })),
    totalPages: data.total_pages || 1,
  };
}

// ─── Combined movie+TV helpers (Explore screen shows one blended feed) ──────

export const ALL_GENRES = [...MOVIE_GENRES, ...TV_GENRES].filter(
  (g, i, arr) => arr.findIndex((x) => x.id === g.id) === i
);

// Looks up a genre's TMDb id from its display name (e.g. "Drama"), used to
// turn a genre chip shown on a content page into a working Explore filter.
export function genreIdForName(name) {
  return ALL_GENRES.find((g) => g.name.toLowerCase() === String(name).toLowerCase())?.id ?? null;
}

export async function getCombinedQuickList(key, page = 1) {
  const [movieRes, tvRes] = await Promise.all([
    key === 'trending' ? getTrendingByType('movie', page) : getQuickList(key, 'movie', page),
    key === 'trending' ? getTrendingByType('tv', page) : getQuickList(key, 'tv', page),
  ]);
  const merged = [...movieRes.results, ...tvRes.results].sort(
    (a, b) => (b.tmdbRating || 0) - (a.tmdbRating || 0)
  );
  return { results: merged, totalPages: Math.max(movieRes.totalPages, tvRes.totalPages) };
}

export async function getCombinedDiscover(params = {}, page = 1) {
  const [movieRes, tvRes] = await Promise.all([
    discoverTMDb({ ...params, mediaType: 'movie', page }),
    discoverTMDb({ ...params, mediaType: 'tv', page }),
  ]);
  const merged = [...movieRes.results, ...tvRes.results].sort(
    (a, b) => (b.tmdbRating || 0) - (a.tmdbRating || 0)
  );
  return { results: merged, totalPages: Math.max(movieRes.totalPages, tvRes.totalPages) };
}


// Pairs a movie-only list with a TV-only list (e.g. now_playing + airing_today)
// and merges them, used for categories where TMDb doesn't have a single
// list name that works for both media types.
export async function getCombinedPairedList(movieKey, tvKey, page = 1) {
  const [movieRes, tvRes] = await Promise.all([
    getQuickList(movieKey, 'movie', page),
    getQuickList(tvKey, 'tv', page),
  ]);
  const merged = [...movieRes.results, ...tvRes.results].sort(
    (a, b) => (b.tmdbRating || 0) - (a.tmdbRating || 0)
  );
  return { results: merged, totalPages: Math.max(movieRes.totalPages, tvRes.totalPages) };
}

// ─── Cfinder ────────────────────────────────────────────────────────────
// Purpose-built discover call (not a wrapper around discoverTMDb above),
// Cfinder needs OR-genre semantics (pipe-separated: "any of these moods'
// genres"), genre EXCLUSION, runtime bounds, and a certification cap, none
// of which discoverTMDb's simpler AND-only genre joining supports. See
// data/cfinderQuestions.js for what feeds into `params` here.
export async function discoverForCfinder(params, page = 1) {
  const type = params.mediaType === 'tv' ? 'tv' : 'movie';
  const qs = new URLSearchParams();
  qs.set('include_adult', 'false');
  qs.set('language', 'en-US');
  qs.set('page', String(page));
  qs.set('sort_by', params.sortBy || 'popularity.desc');
  qs.set('vote_count.gte', String(params.voteCountGte ?? 20));
  if (params.voteAverageGte) qs.set('vote_average.gte', String(params.voteAverageGte));
  if (params.genresOr?.length) qs.set('with_genres', params.genresOr.join('|'));
  if (params.genresExclude?.length) qs.set('without_genres', params.genresExclude.join(','));
  if (type === 'movie' && params.runtimeGte) qs.set('with_runtime.gte', String(params.runtimeGte));
  if (type === 'movie' && params.runtimeLte) qs.set('with_runtime.lte', String(params.runtimeLte));
  // Certification filtering only applied for movies, kept simple and
  // scoped to the one region (US) rather than trying to resolve a
  // per-user region's own rating board, which TMDb also supports but
  // would need a lot more mapping to do well.
  if (type === 'movie' && params.certificationLte) {
    qs.set('certification_country', 'US');
    qs.set('certification.lte', params.certificationLte);
  }

  const data = await tmdbFetch(`/discover/${type}?${qs.toString()}`);
  return {
    results: (data.results || []).map((r) => mapBasic({ ...r, media_type: type })),
    totalPages: data.total_pages || 1,
  };
}