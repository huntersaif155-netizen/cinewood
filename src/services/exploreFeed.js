import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  discoverTMDb, getCombinedQuickList, getTMDbRecommendations, genreIdForName, MOVIE_GENRES, TV_GENRES,
} from './tmdb';
import { getUserProfile, getUserRatings } from './db';
import { filterBlockedGenres } from './cinetune';

// Explore's endless feed. Each shelf is a "recipe" drawn at random with a
// random page, so no two refreshes look alike. About one shelf in four leans
// on the viewer's taste; the rest is open discovery.

const SEEN_KEY = 'explore_seen_ids';
const SEEN_LIMIT = 600;
const LANGUAGES = [
  ['ko', 'Korean'], ['tr', 'Turkish'], ['ja', 'Japanese'], ['hi', 'Hindi'],
  ['ur', 'Urdu'], ['es', 'Spanish'], ['fr', 'French'], ['ta', 'Tamil'],
];

const rand = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const shuffle = (list) => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = rand(0, i);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};
const keyOf = (item) => `${item.mediaType}-${item.tmdbId}`;
const results = (promise) => promise.then((r) => r.results);

export async function loadTaste(uid) {
  const [profile, ratings] = await Promise.all([
    getUserProfile(uid).catch(() => null),
    getUserRatings(uid).catch(() => []),
  ]);
  const genreScore = {};
  ratings.forEach(({ content, rating }) => {
    (content.genres || []).forEach((g) => { genreScore[g] = (genreScore[g] || 0) + Math.max(0, (rating.stars || 0) - 5); });
  });
  const top = Object.keys(genreScore).sort((a, b) => genreScore[b] - genreScore[a]).slice(0, 5);
  return {
    genres: [...new Set([...(profile?.preferredGenres || []), ...top])],
    loved: ratings.filter((r) => (r.rating.stars || 0) >= 7.5 && r.content.tmdbId),
    rated: new Set(ratings.map((r) => `${r.content.mediaType || 'movie'}-${r.content.tmdbId}`)),
  };
}

function discoveryRecipes() {
  const list = [
    { title: 'Popular right now', load: () => results(getCombinedQuickList('popular', rand(1, 8))) },
    { title: 'Critically loved', load: () => results(getCombinedQuickList('top_rated', rand(1, 10))) },
    { title: 'Fresh in theatres', load: () => results(discoverTMDb({ year: new Date().getFullYear(), page: rand(1, 4) })) },
    { title: 'Hidden gems', load: () => results(discoverTMDb({ minRating: 7.4, page: rand(4, 14) })) },
    { title: 'Series worth a weekend', load: () => results(discoverTMDb({ mediaType: 'tv', minRating: 7.5, page: rand(1, 8) })) },
  ];
  MOVIE_GENRES.forEach((g) => list.push({ title: `${g.name} movies`, genre: g.id, load: () => results(discoverTMDb({ genres: [g.id], page: rand(1, 6) })) }));
  TV_GENRES.forEach((g) => list.push({ title: `${g.name} series`, genre: g.id, load: () => results(discoverTMDb({ mediaType: 'tv', genres: [g.id], page: rand(1, 4) })) }));
  LANGUAGES.forEach(([code, name]) => {
    const tv = Math.random() < 0.5;
    list.push({ title: `${name} ${tv ? 'series' : 'cinema'}`, load: () => results(discoverTMDb({ mediaType: tv ? 'tv' : 'movie', language: code, page: rand(1, 3) })) });
  });
  for (let i = 0; i < 8; i += 1) {
    const year = rand(1975, new Date().getFullYear() - 2);
    list.push({ title: `Big in ${year}`, load: () => results(discoverTMDb({ year, page: rand(1, 2) })) });
  }
  return shuffle(list);
}

function tasteRecipes(taste) {
  const because = shuffle(taste.loved).slice(0, 8).map(({ content }) => ({
    title: `Because you liked ${content.name}`,
    load: () => getTMDbRecommendations(content.tmdbId, content.mediaType),
  }));
  const genres = shuffle(taste.genres).map((name) => ({ name, id: genreIdForName(name) })).filter((g) => g.id)
    .map((g) => {
      const tv = !MOVIE_GENRES.some((m) => m.id === g.id);
      return { title: `More ${g.name} for you`, load: () => results(discoverTMDb({ mediaType: tv ? 'tv' : 'movie', genres: [g.id], page: rand(1, 5) })) };
    });
  return shuffle([...because, ...genres]);
}

// Returns a session whose next() yields a few more shelves each call.
export async function createFeed(taste, blockedGenreIds = []) {
  const seen = JSON.parse((await AsyncStorage.getItem(SEEN_KEY).catch(() => null)) || '[]');
  const seenBefore = new Set(seen);
  const used = new Set(taste.rated);
  const discovery = discoveryRecipes();
  const mine = tasteRecipes(taste);
  let first = true;

  return {
    async next() {
      const picks = discovery.splice(0, mine.length ? 3 : 4);
      if (mine.length) picks.splice(rand(1, picks.length), 0, mine.shift());
      if (first) picks.unshift({ title: 'Trending this week', load: () => results(getCombinedQuickList('trending', 1)), keep: true });
      first = false;

      const loaded = await Promise.all(picks.map((p) => p.load().catch(() => [])));
      const shelves = [];
      loaded.forEach((raw, i) => {
        const clean = filterBlockedGenres(raw, blockedGenreIds).filter((x) => x.posterUrl && !used.has(keyOf(x)));
        // Titles shown on recent visits go to the back of the queue.
        const fresh = clean.filter((x) => !seenBefore.has(keyOf(x)));
        const stale = clean.filter((x) => seenBefore.has(keyOf(x)));
        const ordered = picks[i].keep ? clean : [...shuffle(fresh), ...shuffle(stale)];
        const items = ordered.slice(0, 14);
        if (items.length < 4) return;
        items.forEach((x) => used.add(keyOf(x)));
        shelves.push({ id: `${picks[i].title}-${Date.now()}-${i}`, title: picks[i].title, items });
      });
      seen.push(...shelves.flatMap((s) => s.items.slice(0, 6).map(keyOf)));
      AsyncStorage.setItem(SEEN_KEY, JSON.stringify(seen.slice(-SEEN_LIMIT))).catch(() => {});
      return { shelves, done: !discovery.length };
    },
  };
}
