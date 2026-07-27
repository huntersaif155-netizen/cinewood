const TMDB_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMAGE = 'https://image.tmdb.org/t/p/w342';
const TMDB_BACKDROP = 'https://image.tmdb.org/t/p/w780';
const TMDB_PROFILE = 'https://image.tmdb.org/t/p/w185';
const TMDB_TOKEN =
  'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiI3OTM3OTA5ZmNhMDIzZGRjNjVlMjg5YTRhYjg5OWI0NCIsIm5iZiI6MTc4NTEwNzUzNS41NTEsInN1YiI6IjZhNjY5NDRmNzY5ZjcyZTczMjYzMzQ0MCIsInNjb3BlcyI6WyJhcGlfcmVhZCJdLCJ2ZXJzaW9uIjoxfQ.zJZbUZCHc2M5P6MEvkbqmhy0NxpbB6Ll82E6ZuDnNq4';

const HEADERS = { Authorization: `Bearer ${TMDB_TOKEN}` };

const GENRE_MAP = {
  28: 'Action', 12: 'Adventure', 16: 'Animation', 35: 'Comedy',
  80: 'Crime', 99: 'Documentary', 18: 'Drama', 10751: 'Family',
  14: 'Fantasy', 36: 'History', 27: 'Horror', 10402: 'Music',
  9648: 'Mystery', 10749: 'Romance', 878: 'Sci-Fi', 10770: 'TV Movie',
  53: 'Thriller', 10752: 'War', 37: 'Western',
  10759: 'Action & Adventure', 10762: 'Kids', 10763: 'News',
  10764: 'Reality', 10765: 'Sci-Fi & Fantasy', 10766: 'Soap',
  10767: 'Talk', 10768: 'War & Politics',
};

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
    genres: (r.genre_ids || []).map((id) => GENRE_MAP[id]).filter(Boolean),
    tmdbRating: r.vote_average ? parseFloat(r.vote_average.toFixed(1)) : null,
  };
}

export async function searchTMDb(query) {
  if (!query.trim()) return [];
  const data = await tmdbFetch(
    `/search/multi?query=${encodeURIComponent(query)}&include_adult=false&language=en-US&page=1`
  );
  return (data.results || [])
    .filter((r) => r.media_type === 'movie' || r.media_type === 'tv')
    .map(mapBasic);
}

// Trending across movies & TV this week — good for a "what's popular" browse view.
export async function getTrending() {
  const data = await tmdbFetch(`/trending/all/week?language=en-US`);
  return (data.results || [])
    .filter((r) => r.media_type === 'movie' || r.media_type === 'tv')
    .map(mapBasic);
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
    if (type === 'movie' && details.runtime) {
      const h = Math.floor(details.runtime / 60);
      const m = details.runtime % 60;
      runtimeLabel = h > 0 ? `${h}h ${m}m` : `${m}m`;
    } else if (type === 'tv') {
      const parts = [];
      if (details.number_of_seasons) parts.push(`${details.number_of_seasons} Season${details.number_of_seasons !== 1 ? 's' : ''}`);
      if (details.number_of_episodes) parts.push(`${details.number_of_episodes} Ep${details.number_of_episodes !== 1 ? 's' : ''}`);
      runtimeLabel = parts.join(' · ') || null;
    }

    const keywords = (keywordsRes.keywords || keywordsRes.results || [])
      .slice(0, 10)
      .map((k) => k.name);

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

    return {
      trailerKey: trailer?.key || null,
      trailerName: trailer?.name || null,
      cast,
      runtimeLabel,
      tagline: details.tagline || null,
      status: details.status || null,
      tmdbRating: details.vote_average ? parseFloat(details.vote_average.toFixed(1)) : null,
      tmdbVotes: details.vote_count || null,
      backdropUrl: details.backdrop_path ? `${TMDB_BACKDROP}${details.backdrop_path}` : null,
      originalLanguage: (details.original_language || '').toUpperCase(),
      homepage: details.homepage || null,
      contentRating,
      keywords,
      recommendations,
      images,
    };
  } catch {
    return null;
  }
}