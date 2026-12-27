import AsyncStorage from '@react-native-async-storage/async-storage';
import { getUserRatings, getAllContent, getWatchlist, ensureContentDoc } from './db';
import { getTMDbRecommendations, getTMDbBackdrop } from './tmdb';
import { doc, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { buildTasteProfile, tasteMatchScore, tasteDislikePenalty } from './tasteProfile';
import { getCinetuneSettings, filterBlockedGenres, applyTasteOverrides } from './cinetune';
import { isFullyRated } from './seasonRatings';

const MAX_GENRE_ROWS = 5;
const POSITIVE_THRESHOLD = 7; // stars are 0-10, used to pick "because you rated" seeds
const MAX_PER_GENRE_KEY = 4; // diversity cap so one franchise/genre can't fill the whole row
const MAX_TAG_ROWS = 5;
const MAX_ITEMS_PER_TAG_ROW = 12;
const MIN_ITEMS_PER_TAG_ROW = 4; // below this, the row reads as sparse/broken rather than a real recommendation, omit it instead

function ratingDate(rating) {
  if (rating?.createdAt?.toDate) return rating.createdAt.toDate();
  if (rating?.createdAt?.seconds) return new Date(rating.createdAt.seconds * 1000);
  return null;
}

// Newer ratings say more about your CURRENT taste than old ones, a comedy
// you loved three years ago shouldn't count the same as one you loved last
// week when deciding what to show you today. Exponential decay, not a hard
// cutoff, so old ratings still matter, just less. (Kept here, separately
// from tasteProfile.js's own copy, since this one's used for seed-ranking
// in buildBecauseYouRated below, a slightly different job than building
// the profile itself.)
const RECENCY_HALF_LIFE_DAYS = 90;
function recencyWeight(rating) {
  const date = ratingDate(rating);
  if (!date) return 0.7; // unknown age (legacy/imported ratings), treat as moderately old
  const ageDays = (Date.now() - date.getTime()) / (1000 * 60 * 60 * 24);
  return Math.pow(0.5, Math.max(0, ageDays) / RECENCY_HALF_LIFE_DAYS);
}

// Home's Buttercup card needs exactly one title + a reason, nothing
// else getRecommendationsForUser computes (5 genre rows, 5 tag rows, the
// full 12-item becauseYouRated carousel) is used there anymore since
// those moved to Explore. Calling the full function just for heroPick
// was real, measurable waste: every one of those rows does its own
// filter+sort pass, and becauseYouRated alone resolves up to 12 items
// through ensureContentDoc (each a Firestore read, sometimes a write).
// This does the same baseline setup (ratings/watchlist/taste profile,
// unavoidable either way) but asks buildBecauseYouRated for just 1
// candidate instead of 12, and skips genre/tag row-building entirely,
// falling back to a single top-tag or top-genre lookup only if
// becauseYouRated comes up empty.
// Same pick all day, a different one tomorrow. Titles shown in the last 30
// days are skipped while there are other matches left.
async function chooseDailyPick(userId, pool, ratedIds) {
  const key = `dailyPick:${userId}`;
  const today = new Date().toDateString();
  let saved = {};
  try { saved = JSON.parse(await AsyncStorage.getItem(key)) || {}; } catch { saved = {}; }
  if (saved.day === today && saved.pick && !ratedIds.has(saved.pick.item.tmdbId)) return saved.pick;

  const shown = saved.shown || [];
  const fresh = pool.filter((p) => !shown.includes(p.item.tmdbId));
  // If everything was shown already, take the one shown longest ago.
  const next = fresh[0]
    || [...pool].sort((a, b) => shown.indexOf(a.item.tmdbId) - shown.indexOf(b.item.tmdbId))[0];
  if (!next) return null;
  const history = [...shown.filter((id) => id !== next.item.tmdbId), next.item.tmdbId].slice(-30);
  AsyncStorage.setItem(key, JSON.stringify({ day: today, pick: next, shown: history })).catch(() => {});
  return next;
}

export async function getHeroPickForUser(userId) {
  if (!userId) return null;

  const [allContentRaw, cinetune] = await Promise.all([getAllContent(), getCinetuneSettings(userId)]);
  const allContent = filterBlockedGenres(allContentRaw, cinetune.blockedGenreIds);
  const [userRatings, watchlist] = await Promise.all([
    getUserRatings(userId, { allContent }),
    getWatchlist(userId),
  ]);
  if (userRatings.length === 0 && watchlist.length === 0) return null;

  const allContentById = new Map(allContent.map((c) => [c.id, c]));
  const watchlistWithContent = watchlist
    .map((w) => ({ content: allContentById.get(w.contentId) }))
    .filter((w) => w.content);
  let tasteProfile = buildTasteProfile(userRatings, watchlistWithContent);
  tasteProfile = applyTasteOverrides(tasteProfile, cinetune);

  // A pool of good matches, best first, so there is something new to show each day.
  const pool = [];
  const becauseYouRatedRaw = userRatings.length > 0
    ? await buildBecauseYouRated(userRatings, tasteProfile, allContent, 15, cinetune.blockedGenreIds)
    : null;
  (becauseYouRatedRaw?.items || []).forEach((item) => pool.push({
    item, reason: { type: 'seed', title: becauseYouRatedRaw.seedTitles.get(item.tmdbId) || null },
  }));
  if (pool.length < 7) {
    buildTagRows(tasteProfile, allContent, userRatings, watchlistWithContent)
      .forEach((row) => row.items.forEach((item) => pool.push({ item, reason: { type: 'tag', tag: row.tag } })));
  }
  if (pool.length < 7) {
    (await buildGenreRows(userRatings, tasteProfile, allContent))
      .forEach((row) => row.items.forEach((item) => pool.push({ item, reason: { type: 'genre', genre: row.genre } })));
  }
  const ratedIds = new Set(userRatings.map((r) => r.content.tmdbId).filter(Boolean));
  const heroPick = await chooseDailyPick(userId, pool.filter((p) => p.item && !ratedIds.has(p.item.tmdbId)), ratedIds);

  if (heroPick?.item && !heroPick.item.backdropUrl) {
    heroPick.item = await backfillBackdrop(heroPick.item);
  }
  return heroPick;
}

export async function getRecommendationsForUser(userId) {
  if (!userId) return { becauseYouRated: null, genreRows: [], tagRows: [], topGenrePicks: null, heroPick: null };

  // Fetched once up front and threaded through, getUserRatings can then
  // resolve each rated title from this instead of an extra getDoc per
  // title, and buildGenreRows reuses the same (cached) read too.
  const [allContentRaw, cinetune] = await Promise.all([getAllContent(), getCinetuneSettings(userId)]);
  // Cinetune-blocked genres (services/cinetune.js) are excluded from the
  // candidate pool right here, up front, every row built below
  // (genreRows, tagRow, becauseYouRated, heroPick) draws from this same
  // filtered pool, so nothing downstream needs its own blocking check.
  // This only ever affects what the engine surfaces on Home/Explore,
  // titles a friend shares directly in chat are never filtered.
  const allContent = filterBlockedGenres(allContentRaw, cinetune.blockedGenreIds);
  const [userRatings, watchlist] = await Promise.all([
    getUserRatings(userId, { allContent }),
    getWatchlist(userId),
  ]);
  if (userRatings.length === 0 && watchlist.length === 0) {
    return { becauseYouRated: null, genreRows: [], tagRows: [], topGenrePicks: null, heroPick: null };
  }

  // Same shared engine Cfinder uses (see services/tasteProfile.js), genre
  // + tag + director affinity learned from ratings (weighted by how
  // strong the rating is) and watchlist (a real but weaker signal), not a
  // separate "like this genre" toggle. One profile, reused everywhere,
  // instead of Home/Explore/Cfinder each having their own opinion about
  // what someone likes.
  const allContentById = new Map(allContent.map((c) => [c.id, c]));
  const watchlistWithContent = watchlist
    .map((w) => ({ content: allContentById.get(w.contentId) }))
    .filter((w) => w.content);
  let tasteProfile = buildTasteProfile(userRatings, watchlistWithContent);
  // User-manipulable fine-tuning on top of the learned profile, mutes/
  // boosts set from the Cinetune screen (see services/cinetune.js).
  tasteProfile = applyTasteOverrides(tasteProfile, cinetune);

  const [becauseYouRatedRaw, genreRows] = await Promise.all([
    userRatings.length > 0 ? buildBecauseYouRated(userRatings, tasteProfile, allContent, 12, cinetune.blockedGenreIds) : Promise.resolve(null),
    buildGenreRows(userRatings, tasteProfile, allContent),
  ]);
  const tagRows = buildTagRows(tasteProfile, allContent, userRatings, watchlistWithContent);
  const topGenrePicks = genreRows[0] || null;

  // Home's hero card needs one specific title plus a REASON grounded in
  // real signal, not the old rotating-tagline copy. Preferred order: the
  // single best "because you rated" match (it already carries which seed
  // produced it), then top-tag affinity, then top-genre, same fallback
  // order the rows themselves already degrade through when signal is
  // thin. The chosen item is pulled out of becauseYouRated's own list so
  // it isn't shown twice (once as hero, once again in the carousel).
  let heroPick = null;
  let becauseYouRated = becauseYouRatedRaw;
  if (becauseYouRatedRaw?.items?.length > 0) {
    const [heroItem, ...rest] = becauseYouRatedRaw.items;
    heroPick = {
      item: heroItem,
      reason: { type: 'seed', title: becauseYouRatedRaw.seedTitles.get(heroItem.tmdbId) || null },
    };
    becauseYouRated = rest.length > 0 ? { items: rest } : null;
  } else if (tagRows.length > 0) {
    heroPick = { item: tagRows[0].items[0], reason: { type: 'tag', tag: tagRows[0].tag } };
  } else if (topGenrePicks?.items?.length > 0) {
    heroPick = { item: topGenrePicks.items[0], reason: { type: 'genre', genre: topGenrePicks.genre } };
  }

  if (heroPick?.item && !heroPick.item.backdropUrl) {
    heroPick.item = await backfillBackdrop(heroPick.item);
  }

  return { becauseYouRated, genreRows, tagRows, topGenrePicks, heroPick };
}

// Content docs created before backdropUrl was stored (or resolved from
// TMDb's recommendations endpoint before today's ensureContentDoc fix)
// don't have one, HeroPick then falls back to a small corner poster card
// instead of a full-bleed background, which is the "little card on the
// right" regression. Only ever called for the one item that actually
// becomes the hero pick, not every row's worth of items, so this is a
// single extra TMDb call at most, not a batch.
async function backfillBackdrop(item) {
  const backdropUrl = await getTMDbBackdrop(item.tmdbId, item.mediaType).catch(() => null);
  if (!backdropUrl) return item;
  if (item.id) {
    setDoc(doc(db, 'content', item.id), { backdropUrl }, { merge: true }).catch(() => {});
  }
  return { ...item, backdropUrl };
}

async function buildBecauseYouRated(userRatings, tasteProfile, allContent, desiredCount = 12, blockedGenreIds = []) {
  const ratedTmdbIds = new Set(userRatings.map((r) => r.content.tmdbId).filter(Boolean));
  const seeds = userRatings
    // Only finished titles seed "because you rated"; partly rated shows do not.
    .filter((r) => isFullyRated(r.rating) && r.content.tmdbId && (r.rating.stars || 0) >= POSITIVE_THRESHOLD)
    .sort((a, b) => {
      // Higher-rated AND more recent seeds first, a 9/10 from last week
      // says more about what to show today than a 9/10 from two years ago.
      const scoreA = (a.rating.stars || 0) * recencyWeight(a.rating);
      const scoreB = (b.rating.stars || 0) * recencyWeight(b.rating);
      return scoreB - scoreA;
    })
    .slice(0, 8);

  if (seeds.length === 0) return null;

  const seedResults = await Promise.all(
    seeds.map((s) =>
      getTMDbRecommendations(s.content.tmdbId, s.content.mediaType)
        .then((items) => ({
          // getTMDbRecommendations hits TMDb directly per seed, these
          // candidates never passed through allContent's up-front
          // filterBlockedGenres, so a blocked genre could otherwise slip
          // back in through this one row even though every other row is
          // built from the already-filtered pool. Filter here too.
          items: filterBlockedGenres(items, blockedGenreIds),
          weight: (s.rating.stars || 0) * recencyWeight(s.rating),
          seedTitle: s.content.name,
        }))
        .catch(() => ({ items: [], weight: 0, seedTitle: null }))
    )
  );

  const scored = new Map();
  seedResults.forEach(({ items, weight, seedTitle }) => {
    items.forEach((item) => {
      if (ratedTmdbIds.has(item.tmdbId)) return;

      // tasteMatchScore blends genre + tag + director affinity (see
      // services/tasteProfile.js), tag-aware when the item has keyword
      // data, gracefully falling back to genre+director when it doesn't
      // (TMDb's "recommendations" endpoint doesn't return keywords, so
      // most items here won't have them; that's fine, seed similarity
      // already anchors the score and genre/director still sharpen it).
      const affinity = tasteMatchScore(item, tasteProfile);
      const dislike = tasteDislikePenalty(item, tasteProfile);
      // Seed similarity still anchors the score; taste affinity and
      // TMDB's own rating nudge it up; something that overlaps a genre/
      // director/tag consistently rated low pulls it down instead of
      // just failing to get a boost.
      const bump = weight + affinity * 2 + (item.tmdbRating || 0) / 10 - dislike * 1.5;

      const existing = scored.get(item.tmdbId);
      if (existing) {
        existing.score += bump;
        // Track whichever single seed contributed the most to this
        // item's score, so the hero card can say "because you loved
        // ___" and actually be telling the truth.
        if (bump > existing.bestSeedBump) {
          existing.bestSeedBump = bump;
          existing.bestSeedTitle = seedTitle;
        }
      } else {
        scored.set(item.tmdbId, { item, score: bump, bestSeedBump: bump, bestSeedTitle: seedTitle });
      }
    });
  });

  const ranked = [...scored.values()].sort((a, b) => b.score - a.score);

  // Diversity pass: cap how many results share the same top-2-genre combo,
  // so the row isn't six sequels of one franchise just because they all
  // individually scored well.
  const genreKeyCounts = new Map();
  const diversified = [];
  const seedTitles = new Map(); // tmdbId -> the seed title that earned it its spot
  for (const { item, bestSeedTitle } of ranked) {
    const key = (item.genres || []).slice(0, 2).sort().join('|') || 'unknown';
    const count = genreKeyCounts.get(key) || 0;
    if (count >= MAX_PER_GENRE_KEY) continue;
    genreKeyCounts.set(key, count + 1);
    diversified.push(item);
    seedTitles.set(item.tmdbId, bestSeedTitle);
    if (diversified.length >= desiredCount) break;
  }

  // TMDb's "recommendations" endpoint returns raw TMDb-shaped items
  // (posterUrl, tmdbId, see mapBasic in services/tmdb.js), not the
  // Firestore content-doc shape (thumbnailUrl, id) everything else in
  // this app's UI is built around, LibraryRow reads item.thumbnailUrl
  // and ContentDetail navigates on item.id, so left as-is these render
  // with no poster and go nowhere when tapped. Resolve each one: reuse
  // the doc already in allContent when this title's been seen in the app
  // before (no extra read), otherwise create it via ensureContentDoc,
  // exactly what happens anyway the first time anyone opens this title
  // from search or a TMDb-sourced list.
  const byTmdbId = new Map(allContent.map((c) => [String(c.tmdbId), c]));
  const resolvedPairs = await Promise.all(diversified.map(async (item) => {
    const existing = byTmdbId.get(String(item.tmdbId));
    if (existing) return [existing, item];
    try {
      const created = await ensureContentDoc({
        tmdbId: item.tmdbId, mediaType: item.mediaType, name: item.name,
        thumbnailUrl: item.posterUrl, backdropUrl: item.backdropUrl, year: item.year, genres: item.genres,
        overview: item.overview, tmdbRating: item.tmdbRating,
      });
      return [created, item];
    } catch {
      return [null, item];
    }
  }));
  const items = [];
  const resolvedSeedTitles = new Map();
  resolvedPairs.forEach(([resolvedItem, originalItem]) => {
    if (!resolvedItem) return;
    items.push(resolvedItem);
    resolvedSeedTitles.set(resolvedItem.tmdbId, seedTitles.get(originalItem.tmdbId));
  });

  return items.length > 0 ? { items, seedTitles: resolvedSeedTitles } : null;
}

async function buildGenreRows(userRatings, tasteProfile, allContent) {
  const topGenres = [...tasteProfile.genreAffinity.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_GENRE_ROWS)
    .map(([genre]) => genre);

  if (topGenres.length === 0) return [];

  const ratedContentIds = new Set(userRatings.map((r) => r.content.id));
  allContent = allContent || (await getAllContent());

  // Community rating stats (count + sum) are denormalized directly onto
  // each content doc (kept in sync by addRating/editRating/deleteRating),
  // so this no longer needs to separately read every title's ratings
  // subcollection, that was N reads for N titles, every time Home loaded.

  // Raw average rating is a bad "top rated" signal on a small friend-group
  // app: one person giving a title a single 10/10 would outrank a title
  // twenty people rated a solid 8.5. We fix that with a Bayesian/"weighted
  // rating" blend (the same idea IMDb's own Top 250 uses): a title's score
  // is pulled toward a trustworthy prior until it has earned enough of its
  // own ratings to stand on its own.
  //   weighted = (v / (v + m)) * R  +  (m / (v + m)) * C
  //     v = how many people in-app rated it (confidence)
  //     R = their average rating
  //     C = the prior it's pulled toward when v is low (TMDb's rating if
  //         known, otherwise the app-wide average so far)
  //     m = how many ratings it takes to mostly trust R over C
  const CONFIDENCE_RATINGS = 5; // ~5 in-app ratings before a title mostly stands on its own score
  const knownRatings = allContent
    .map((c) => c.tmdbRating)
    .filter((r) => r != null);
  const globalPrior = knownRatings.length
    ? knownRatings.reduce((sum, r) => sum + r, 0) / knownRatings.length
    : 6.5; // sane fallback if nothing has a TMDb rating yet

  const withStats = allContent
    .filter((c) => !ratedContentIds.has(c.id))
    .map((c) => {
      const ratingsCount = c.ratingCount || 0;
      const communityAvg = ratingsCount ? (c.ratingSum || 0) / ratingsCount : null;

      // Nothing to rank it by at all, no in-app ratings and no TMDb score.
      if (communityAvg == null && c.tmdbRating == null) return null;

      const prior = c.tmdbRating != null ? c.tmdbRating : globalPrior;
      const R = communityAvg != null ? communityAvg : prior;
      const weightedRating =
        (ratingsCount / (ratingsCount + CONFIDENCE_RATINGS)) * R +
        (CONFIDENCE_RATINGS / (ratingsCount + CONFIDENCE_RATINGS)) * prior;

      return {
        ...c,
        avgRating: Math.round((communityAvg != null ? communityAvg : prior) * 10) / 10, // shown to the user
        weightedRating, // used only for ranking
        ratingsCount,
      };
    })
    .filter(Boolean);

  const rows = topGenres
    .map((genre) => {
      const items = withStats
        .filter((c) => (c.genres || []).includes(genre))
        .sort((a, b) => {
          // Community rating still leads (that's what "top rated" in this
          // genre means), but within a close call, tag/director affinity
          // breaks the tie toward whichever one is actually more your
          // specific thing, e.g. two similarly-rated Horror titles, one
          // "psychological" and one "slasher," rank by which of those
          // tags you've actually responded well to.
          const ratingDiff = b.weightedRating - a.weightedRating;
          if (Math.abs(ratingDiff) > 0.4) return ratingDiff;
          const tasteDiff = tasteMatchScore(b, tasteProfile) - tasteMatchScore(a, tasteProfile);
          if (Math.abs(tasteDiff) > 0.05) return tasteDiff;
          if (b.weightedRating !== a.weightedRating) return b.weightedRating - a.weightedRating;
          return b.ratingsCount - a.ratingsCount; // tie-break: more people vouching for it wins
        })
        .slice(0, 12);
      return items.length > 0 ? { genre, items } : null;
    })
    .filter(Boolean);

  return rows;
}

// One row per top tag (see services/tasteProfile.js for how tag affinity
// is learned) instead of a single row blending several tags together,
// "psychological thriller" and "heist" say very different things about
// what to show even though both might be someone's top two tags, and
// merging them into one row was hiding that. Each row is scored purely
// against its own tag's affinity, so a title strong in tag A but weak in
// tag B shows up in A's row and not B's, rather than one blended score
// deciding its fate everywhere. Falls back to nothing for anyone without
// enough tagged rating/watchlist history yet, same requirement as
// before, this needs keyword data on content docs.
function buildTagRows(tasteProfile, allContent, userRatings, watchlistWithContent) {
  const topTags = [...tasteProfile.tagAffinity.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_TAG_ROWS)
    .map(([tag]) => tag);
  if (topTags.length === 0) return [];

  const excludeIds = new Set([
    ...userRatings.map((r) => r.content.id),
    ...watchlistWithContent.map((w) => w.content.id),
  ]);
  const candidates = allContent.filter((c) => !excludeIds.has(c.id) && c.keywords?.length);

  const usedIds = new Set(); // a title already used in an earlier (higher-affinity) tag's row doesn't repeat in a later one
  const rows = [];
  for (const tag of topTags) {
    const items = candidates
      .filter((c) => !usedIds.has(c.id) && c.keywords.includes(tag))
      .map((c) => ({ content: c, score: tasteMatchScore(c, tasteProfile) - tasteDislikePenalty(c, tasteProfile) }))
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_ITEMS_PER_TAG_ROW)
      .map((s) => s.content);
    if (items.length < MIN_ITEMS_PER_TAG_ROW) continue;
    items.forEach((c) => usedIds.add(c.id));
    rows.push({ tag, items });
  }
  return rows;
}
