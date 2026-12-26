import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { ALL_GENRES, GENRE_MAP } from './tmdb';

// Cinetune: the user-facing control panel over their own recommendation
// engine. Two independent things live here, and it's worth keeping them
// conceptually separate even though they share one settings doc:
//
//  - BLOCKING (blockedGenreIds): a hard content filter. A blocked genre is
//    fully excluded from Search, Explore, and Cfinder — not down-ranked,
//    not deprioritized, just not shown. It does NOT touch chat: a friend
//    sharing a blocked-genre title still renders normally there, because
//    blocking is about what the engine surfaces to you, not about
//    censoring what people send you directly. Callers that render shared
//    content in chat simply never call the blocking filter at all.
//
//  - TASTE OVERRIDES (mutedAffinities / boostedAffinities): fine-tuning of
//    what services/tasteProfile.js already learned from ratings/watchlist.
//    Muting a genre/tag/director zeroes its affinity out of the profile
//    (as if the person had never shown that signal) without deleting the
//    ratings that produced it. Boosting pins it to max affinity. This is
//    a per-key override layered on top of the learned profile at read
//    time (see applyTasteOverrides) — the underlying ratings, and the
//    profile rebuilt from them, are never modified.
//
// Both are stored on the user doc under `cinetune`, written with setDoc
// merge:true so this never has to know the doc's other fields.

const EMPTY_AFFINITY_OVERRIDES = { genre: [], tag: [], director: [] };

function defaultSettings() {
  return {
    blockedGenreIds: [],
    mutedAffinities: { ...EMPTY_AFFINITY_OVERRIDES },
    boostedAffinities: { ...EMPTY_AFFINITY_OVERRIDES },
  };
}

export async function getCinetuneSettings(userId) {
  if (!userId) return defaultSettings();
  const snap = await getDoc(doc(db, 'users', userId));
  const stored = snap.exists() ? snap.data()?.cinetune : null;
  const defaults = defaultSettings();
  if (!stored) return defaults;
  return {
    blockedGenreIds: stored.blockedGenreIds || defaults.blockedGenreIds,
    mutedAffinities: { ...defaults.mutedAffinities, ...(stored.mutedAffinities || {}) },
    boostedAffinities: { ...defaults.boostedAffinities, ...(stored.boostedAffinities || {}) },
  };
}

export async function updateCinetuneSettings(userId, patch) {
  if (!userId) return;
  await setDoc(doc(db, 'users', userId), { cinetune: patch }, { merge: true });
}

export function genreNamesForIds(ids) {
  return new Set((ids || []).map((id) => GENRE_MAP[id]).filter(Boolean));
}

// content: anything with a `.genres` array of display names (every content
// doc and every mapped TMDb result already has this shape — see mapBasic
// in tmdb.js and ensureContentDoc in db.js).
export function isBlockedByGenre(content, blockedGenreIds) {
  if (!content || !blockedGenreIds?.length) return false;
  const blockedNames = genreNamesForIds(blockedGenreIds);
  return (content.genres || []).some((g) => blockedNames.has(g));
}

// The one-line filter every search/explore/cfinder result list gets
// passed through before it's shown. Never call this on content rendered
// from a chat message — see module comment above.
export function filterBlockedGenres(items, blockedGenreIds) {
  if (!blockedGenreIds?.length) return items;
  const blockedNames = genreNamesForIds(blockedGenreIds);
  return items.filter((item) => !(item?.genres || []).some((g) => blockedNames.has(g)));
}

// Layers mutedAffinities/boostedAffinities on top of a profile already
// built by buildTasteProfile — called at read time so the underlying
// ratings and the profile math in tasteProfile.js never need to know
// overrides exist. Muted keys are removed entirely (score 0, same as
// "never learned"); boosted keys are pinned to 1 (max affinity), so they
// behave like the strongest thing the algorithm has learned, matching
// what the Cinetune screen shows the user.
export function applyTasteOverrides(profile, overrides) {
  if (!profile || !overrides) return profile;
  const dims = [
    ['genreAffinity', 'genre'],
    ['tagAffinity', 'tag'],
    ['directorAffinity', 'director'],
  ];
  const next = { ...profile };
  dims.forEach(([mapKey, dim]) => {
    const muted = new Set(overrides.mutedAffinities?.[dim] || []);
    const boosted = overrides.boostedAffinities?.[dim] || [];
    const source = profile[mapKey] || new Map();
    const out = new Map(source);
    muted.forEach((k) => out.delete(k));
    boosted.forEach((k) => { if (!muted.has(k)) out.set(k, 1); });
    next[mapKey] = out;
  });
  return next;
}

// Ranked list of what the algorithm has learned, for the Cinetune screen
// to display — each entry carries enough to render a bar/chip and to know
// whether it's currently muted/boosted by the user.
export function rankedAffinities(profile, dim, overrides, limit = 12) {
  const mapKey = dim === 'genre' ? 'genreAffinity' : dim === 'tag' ? 'tagAffinity' : 'directorAffinity';
  const map = profile?.[mapKey];
  if (!map) return [];
  const muted = new Set(overrides?.mutedAffinities?.[dim] || []);
  const boosted = new Set(overrides?.boostedAffinities?.[dim] || []);
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([key, score]) => ({ key, score, muted: muted.has(key), boosted: boosted.has(key) }));
}

export { ALL_GENRES };
