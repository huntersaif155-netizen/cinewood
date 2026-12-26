import { doc, getDoc, setDoc, addDoc, deleteDoc, collection, serverTimestamp, getDocs, query, orderBy } from 'firebase/firestore';
import { db } from './firebase';
import { logOperation, isDeveloperEmail } from './usageLogger';
import { getUserRatings, getWatchlist, getAllContent, ensureContentDoc, notifyChatMembers } from './db';
import { discoverForCfinder, getTMDbDetails, GENRE_MAP } from './tmdb';
import { buildTasteProfile, tasteMatchScore, tasteDislikePenalty } from './tasteProfile';
import { getCinetuneSettings, applyTasteOverrides } from './cinetune';
import {
  MOOD_GENRES, PRIMARY_MOOD_GENRES, HALF_ATTENTION_BOOST_GENRES, FAMILY_EXCLUDE_GENRES,
  VIOLENCE_EXCLUDE_GENRES, MOOD_CONTRADICTING_GENRES, RUNTIME_BOUNDS, DISCOVERY_TUNING, WILDCARD_SLOTS,
} from '../data/cfinderQuestions';

// ----------------------------------------------------------------------------
// Cfinder — "what should I watch tonight," narrowed down by an 8-question
// flow instead of endless scrolling. Everything here is a thin, honest
// mapping onto what TMDb's /discover endpoint can actually filter on (see
// data/cfinderQuestions.js's comments for where that mapping has real
// limits — TV runtime, "avoid sad endings").
// ----------------------------------------------------------------------------

export const CFINDER_DAILY_LIMIT = 3;
const CFINDER_WINDOW_MS = 24 * 60 * 60 * 1000;

// Firestore rejects any write containing a literal `undefined` field value
// outright — that's exactly the "can't convert undefined values to
// objects" class of error. `answers` is free-form quiz state (see
// CFINDER_STEPS): depending on which questions actually applied for a
// given run (e.g. the movie-only "no franchise" question never gets
// answered on a TV run), some keys can legitimately be unset. Rather than
// track down and special-case every such key by hand, this strips any
// `undefined` value out right before either write that persists the raw
// `answers` object, so a shape like that can never reach Firestore.
function stripUndefined(obj) {
  return Object.fromEntries(Object.entries(obj || {}).filter(([, v]) => v !== undefined));
}
const SHARE_EXPIRY_DAYS = 5;
const RUN_EXPIRY_DAYS = 5;

function formatCountdown(ms) {
  if (ms <= 0) return null;
  const totalMinutes = Math.ceil(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours <= 0) return `${minutes}m`;
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
}

// Ensures a Cinewood content doc exists for a raw TMDb pick — Cfinder
// candidates are fresh TMDb discover results, most of which have never
// been added to Cinewood before. Routes through the shared, race-safe
// ensureContentDoc in db.js rather than duplicating its own check-then-
// create, same as every other "add this TMDb title if it's new" call site.
export async function ensureContentForTmdbItem(item, userId) {
  const contentDoc = await ensureContentDoc({
    tmdbId: item.tmdbId,
    mediaType: item.mediaType || null,
    name: item.name,
    thumbnailUrl: item.posterUrl,
    year: item.year ? Number(item.year) : null,
    genres: item.genres || [],
    addedBy: userId,
    overview: item.overview || null,
    tmdbRating: item.tmdbRating ?? null,
  });
  return contentDoc.id;
}

// ---- Daily usage limit ------------------------------------------------------
// A rolling 24-hour window from the FIRST use in the current window, not a
// calendar-day reset — "3 uses, then wait a genuine 24 hours" rather than
// "3 uses, then wait until an arbitrary local midnight" (which could mean
// anywhere from a few minutes to nearly 24h depending on when in the day
// someone started). Firestore-backed (not just local AsyncStorage) so it
// can't be trivially reset by reinstalling the app — same reasoning as the
// onboarding-flag fix elsewhere in this app. Soft limit, not a hard
// security guarantee (a determined client could still bypass it), but
// that's an acceptable trade-off for a UX/quota-protection cap, not a
// security boundary.
//
// Developer allowlist (see services/usageLogger.js's DEVELOPER_EMAILS) gets
// unlimited runs — always `allowed: true`, no window tracked for them at
// all.
export async function checkCfinderUsage(userId, userEmail) {
  if (isDeveloperEmail(userEmail)) {
    return { allowed: true, count: 0, remaining: Infinity, unlimited: true };
  }
  const ref = doc(db, 'users', userId);
  const snap = await getDoc(ref);
  logOperation('read', 'users', userId);
  const usage = snap.exists() ? snap.data().cfinderUsage : null;
  const now = Date.now();
  const windowStart = usage?.windowStart || 0;
  const windowActive = now - windowStart < CFINDER_WINDOW_MS;
  const count = windowActive ? (usage?.count || 0) : 0;
  const resetInMs = windowActive ? (windowStart + CFINDER_WINDOW_MS - now) : 0;
  return {
    allowed: count < CFINDER_DAILY_LIMIT,
    count,
    remaining: Math.max(0, CFINDER_DAILY_LIMIT - count),
    resetInMs,
    resetLabel: formatCountdown(resetInMs),
  };
}

export async function recordCfinderUsage(userId, userEmail) {
  if (isDeveloperEmail(userEmail)) return 0;
  const ref = doc(db, 'users', userId);
  const snap = await getDoc(ref);
  const usage = snap.exists() ? snap.data().cfinderUsage : null;
  const now = Date.now();
  const windowActive = usage?.windowStart && (now - usage.windowStart < CFINDER_WINDOW_MS);
  const newCount = (windowActive ? (usage.count || 0) : 0) + 1;
  const windowStart = windowActive ? usage.windowStart : now;
  await setDoc(ref, { cfinderUsage: { windowStart, count: newCount } }, { merge: true });
  logOperation('update', 'users', userId);
  return newCount;
}

// ---- Answers -> TMDb discover params ---------------------------------------
function buildDiscoverParams(answers, blockedGenreIds = []) {
  const type = answers.mediaType === 'tv' ? 'tv' : 'movie';
  const moodGenres = MOOD_GENRES[answers.mood]?.[type] || [];
  const genresOr = new Set(moodGenres);

  if (answers.attention === 'half') {
    HALF_ATTENTION_BOOST_GENRES[type].forEach((g) => genresOr.add(g));
  }

  const genresExclude = new Set();
  // Genres that would contradict the chosen mood — this is what actually
  // fixes "picked Intense/Thriller, got a Comedy/Romance" (see the
  // MOOD_CONTRADICTING_GENRES comment): with_genres alone is an OR match
  // against a title's full genre list, so a Thriller+Comedy movie passes
  // it either way. Excluding Comedy/Family/etc. for that mood is what
  // keeps a genuinely mixed-genre title out.
  (MOOD_CONTRADICTING_GENRES[answers.mood]?.[type] || []).forEach((g) => genresExclude.add(g));
  if (answers.company === 'family') {
    FAMILY_EXCLUDE_GENRES[type].forEach((g) => genresExclude.add(g));
  }
  if (answers.avoid === 'violence') {
    VIOLENCE_EXCLUDE_GENRES[type].forEach((g) => genresExclude.add(g));
  }
  // Cinetune (services/cinetune.js) — genres the user has explicitly
  // blocked from the recommendation engine. Folded into the same
  // genresExclude set the mood/family/violence logic above already
  // builds, so it reaches TMDb's without_genres exactly the same way —
  // no separate filtering pass needed downstream.
  (blockedGenreIds || []).forEach((g) => genresExclude.add(g));
  // "avoid: sadEndings" intentionally has no effect — see
  // data/cfinderQuestions.js's comment on that option. Nothing to add here.

  const tuning = DISCOVERY_TUNING[answers.discovery] || DISCOVERY_TUNING.comfort;
  const runtime = type === 'movie' ? RUNTIME_BOUNDS[answers.time] : null;

  // The genre(s) that actually DEFINE the chosen mood, as opposed to
  // genresOr above (which is deliberately wider, so TMDb's OR-only
  // with_genres has a large enough pool to page through). Translated from
  // ids to the same display names mapBasic() puts on every candidate, so
  // runCfinderSearch can check a candidate's own genre list against it
  // without needing a second, id-based genre representation everywhere.
  const primaryGenreIds = PRIMARY_MOOD_GENRES[answers.mood]?.[type] || [];
  const primaryGenreNames = new Set(primaryGenreIds.map((id) => GENRE_MAP[id]).filter(Boolean));

  return {
    mediaType: type,
    genresOr: Array.from(genresOr),
    genresExclude: Array.from(genresExclude),
    sortBy: tuning.sortBy,
    voteCountGte: tuning.voteCountGte,
    voteAverageGte: tuning.voteAverageGte,
    runtimeGte: runtime?.gte,
    runtimeLte: runtime?.lte,
    certificationLte: answers.company === 'family' && type === 'movie' ? 'PG-13' : null,
    primaryGenreNames,
  };
}

// A candidate's first-listed genre is the closest signal TMDb's response
// gives us to "primary genre" — there's no explicit field for it. Good
// enough to distinguish "this IS a Romance" from "this happens to have a
// Romance subplot buried third in its genre list", which with_genres alone
// can't tell apart at all.
function isPrimaryGenreMatch(item, primaryGenreNames) {
  if (!primaryGenreNames || primaryGenreNames.size === 0) return true; // no primary concept for this mood — don't penalize anything
  return !!item.genres?.[0] && primaryGenreNames.has(item.genres[0]);
}

// Composite popularity signal — TMDb's own `popularity` (buzz/traffic)
// carries more weight than vote_average (quality), since the complaint
// was specifically about obscure, barely-voted-on titles surfacing, not
// about middling-but-well-known ones. Raw scale (unbounded popularity +
// rating*15) — callers that want to blend this with a 0-1 taste score
// should normalize it against the pool's own max first (see
// normalizeToPool below), not use it as-is.
function popularityScore(item) {
  return (item.popularity || 0) + (item.tmdbRating || 0) * 15;
}

// Rescales a raw score onto 0-1 relative to the highest value seen in
// THIS pool/run — not a global constant — so it combines predictably
// with taste/dislike scores regardless of how popular this particular
// mood's candidates happen to be.
function normalizeToPool(items, scoreFn) {
  const scores = items.map(scoreFn);
  const max = Math.max(0, ...scores);
  return items.map((item, i) => (max > 0 ? scores[i] / max : 0));
}

// ---- Previously-surfaced picks ---------------------------------------------
// Cfinder used to have no memory of what it had already shown someone, so
// the same handful of popular titles in a narrow mood/genre pool could come
// back run after run. Tracked independently of rated/watchlisted state —
// something can be unrated, not on the watchlist, AND already-shown, and
// that last reason alone is enough to skip it next time.
//
// This used to be permanent — once shown, excluded forever, no matter what
// the person did with it. That meant someone who only watched 1 of 15
// picks quietly lost the other 14 forever the moment the pool moved on to
// fresh candidates, since nothing ever brought an ignored pick back. Now
// each entry carries *when* it was shown, and an ignored (not rated, not
// watchlisted, not manually dismissed) pick becomes eligible again after
// ROTATION_DAYS — so it keeps resurfacing, roughly monthly, until the
// person actually does something with it. Rated/watchlisted picks are
// excluded outright elsewhere (see runCfinderSearch) — this rotation only
// ever applies to picks nobody has acted on yet.
const MAX_TRACKED_SEEN_IDS = 300; // bounded so this field can't grow forever on heavy users
const ROTATION_DAYS = 30;
const ROTATION_MS = ROTATION_DAYS * 24 * 60 * 60 * 1000;

async function getCfinderSeenMap(userId) {
  const ref = doc(db, 'users', userId);
  const snap = await getDoc(ref);
  logOperation('read', 'users', userId);
  const arr = (snap.exists() ? snap.data().cfinderSeen : []) || [];
  return new Map(arr.map((e) => [String(e.id), e.shownAt]));
}

async function recordCfinderSeenIds(userId, newTmdbIds) {
  if (!newTmdbIds.length) return;
  const ref = doc(db, 'users', userId);
  const snap = await getDoc(ref);
  const existing = (snap.exists() ? snap.data().cfinderSeen : []) || [];
  const now = Date.now();
  const newIdSet = new Set(newTmdbIds.map(String));
  // Keep the most recently-shown ids when trimming to the cap, so what
  // falls off first is whatever was surfaced longest ago.
  const merged = [
    ...existing.filter((e) => !newIdSet.has(String(e.id))),
    ...newTmdbIds.map((id) => ({ id, shownAt: now })),
  ].slice(-MAX_TRACKED_SEEN_IDS);
  await setDoc(ref, { cfinderSeen: merged }, { merge: true });
  logOperation('update', 'users', userId);
}

// ---- Manual "don't recommend again" ----------------------------------------
// Separate from the rotation above and permanent — someone saying "not
// this one" is a real, deliberate signal that shouldn't quietly expire
// after 30 days like an ignored pick does.
async function getCfinderDismissedIds(userId) {
  const ref = doc(db, 'users', userId);
  const snap = await getDoc(ref);
  logOperation('read', 'users', userId);
  return new Set(((snap.exists() ? snap.data().cfinderDismissed : []) || []).map(String));
}

export async function dismissCfinderPicks(userId, tmdbIds) {
  if (!tmdbIds?.length) return;
  const ref = doc(db, 'users', userId);
  const snap = await getDoc(ref);
  const existing = (snap.exists() ? snap.data().cfinderDismissed : []) || [];
  const merged = [...new Set([...existing.map(String), ...tmdbIds.map(String)])];
  await setDoc(ref, { cfinderDismissed: merged }, { merge: true });
  logOperation('update', 'users', userId);
}


const MAX_PAGES = 6;
const ENRICH_CHECK_CAP = 45; // bounded detail-fetch batch shared by the franchise filter and taste enrichment
const MAX_PER_DIRECTOR = 2; // diversity cap on the final picks

// Fills in the fields /discover doesn't return (keywords, director) from a
// full TMDb details call, for candidates that got one — see the
// enrichment step in runCfinderSearch. A no-op (returns the candidate
// unchanged) for anything outside the enrichment cap.
function withEnrichment(candidate, details) {
  if (!details) return candidate;
  return { ...candidate, keywords: (details.keywords || []).map((k) => k.name), director: details.director };
}

// Caps how many times the same director appears in the final list — heavy
// taste-weighting for someone who loves one director could otherwise fill
// the whole list with their filmography. `ranked` is the full
// taste-ranked, dislike-filtered pool to pull replacements from when
// something gets bumped for exceeding the cap.
function diversify(picked, ranked, desiredCount) {
  const directorCounts = new Map();
  const usedIds = new Set();
  const kept = [];
  const overflow = [];

  picked.forEach((s) => {
    const director = s.candidate.director;
    const count = director ? (directorCounts.get(director) || 0) : 0;
    if (director && count >= MAX_PER_DIRECTOR) { overflow.push(s); return; }
    if (director) directorCounts.set(director, count + 1);
    usedIds.add(s.candidate.tmdbId);
    kept.push(s);
  });
  if (overflow.length === 0) return kept;

  for (const s of ranked) {
    if (kept.length >= desiredCount) break;
    if (usedIds.has(s.candidate.tmdbId)) continue;
    const director = s.candidate.director;
    const count = director ? (directorCounts.get(director) || 0) : 0;
    if (director && count >= MAX_PER_DIRECTOR) continue;
    if (director) directorCounts.set(director, count + 1);
    usedIds.add(s.candidate.tmdbId);
    kept.push(s);
  }
  // Backfill pool also capped out on every remaining director — fall back
  // to the original overflow rather than short-changing the final count.
  let i = 0;
  while (kept.length < desiredCount && i < overflow.length) {
    kept.push(overflow[i]);
    i += 1;
  }
  return kept;
}

// The engine itself — overfetches candidate pages, excludes anything the
// user's already rated (never re-recommend that, per spec), optionally
// filters out anything belonging to a TMDb collection (movies only — see
// cfinderQuestions), then flags (not excludes) anything already on the
// user's watchlist so the UI can say "already on your list" instead of
// silently repeating it.

// Wraps a promise so a rejection carries which specific call produced it —
// the toast/log only ever showed "Cannot convert undefined value to
// object" with no indication of WHICH of several parallel calls threw it,
// so a repeat failure couldn't be narrowed down any further than "one of
// these four things". Tags the message instead of swallowing it.
export function tagStep(label, promise) {
  return promise.catch((err) => {
    throw new Error(`[${label}] ${err?.message || err}`);
  });
}

export async function runCfinderSearch(userId, answers) {
  const [ratingPairs, watchlist, allContent, seenMap, dismissedTmdbIds, cinetune] = await Promise.all([
    tagStep('getUserRatings', getUserRatings(userId)),
    tagStep('getWatchlist', getWatchlist(userId)),
    tagStep('getAllContent', getAllContent()),
    tagStep('getCfinderSeenIds', getCfinderSeenMap(userId)),
    tagStep('getCfinderDismissedIds', getCfinderDismissedIds(userId)),
    tagStep('getCinetuneSettings', getCinetuneSettings(userId)),
  ]);

  let ratedTmdbIds, contentById, watchlistTmdbIds, watchlistWithContent, tasteProfile, params, desiredCount;
  try {
    ratedTmdbIds = new Set(ratingPairs.map((p) => String(p.content?.tmdbId || '')).filter(Boolean));
    contentById = new Map(allContent.map((c) => [c.id, c]));
    watchlistWithContent = watchlist.map((w) => ({ content: contentById.get(w.contentId) })).filter((w) => w.content);
    watchlistTmdbIds = new Set(watchlistWithContent.map((w) => String(w.content.tmdbId || '')).filter(Boolean));
    // Ratings + watchlist, both already fetched above — no extra reads to
    // build this. Degrades gracefully to plain mood/popularity ranking
    // (tasteMatchScore returns 0 for everything) for a brand new account
    // with nothing rated or saved yet.
    tasteProfile = buildTasteProfile(ratingPairs, watchlistWithContent);
    // Same user-manipulable fine-tuning Explore/Home apply (see
    // services/cinetune.js) — Cfinder blends this into its mood-match
    // scoring below exactly like the rest of the learned profile.
    tasteProfile = applyTasteOverrides(tasteProfile, cinetune);
    params = buildDiscoverParams(answers, cinetune.blockedGenreIds);
    desiredCount = Math.max(1, Math.min(15, answers.pickCount || 6));
  } catch (err) {
    throw new Error(`[setup] ${err?.message || err}`);
  }

  const candidates = [];
  const dedupeIds = new Set();
  let page = 1;
  let totalPages = MAX_PAGES;
  // Overfetch buffer: the franchise-detail-filter step (below) can remove a
  // chunk of candidates, and now that non-primary-genre matches get pushed
  // behind primary matches (see below) rather than filling the row in raw
  // fetch order, a thin primary pool also needs enough secondary candidates
  // in reserve to fall back on — so this gathers a bit more than before.
  const overfetchTarget = (answers.noFranchise ? desiredCount * 3 : desiredCount * 2) + 10;
  while (candidates.length < overfetchTarget && page <= Math.min(MAX_PAGES, totalPages)) {
    let pageResult;
    try {
      // eslint-disable-next-line no-await-in-loop
      pageResult = await discoverForCfinder(params, page);
    } catch (err) {
      // A single flaky page (rate limit, brief network hiccup) used to
      // throw away everything already gathered from earlier pages and
      // fail the entire search — bouncing the person back to the quiz
      // with zero explanation, repeatedly, on the very next attempt too.
      // Stop paging and work with whatever's already been gathered
      // instead; a smaller-than-requested set of real picks beats no
      // picks and a silent failure.
      console.warn('Cfinder: discover page fetch failed, stopping early at page', page, err);
      break;
    }
    const { results, totalPages: tp } = pageResult;
    totalPages = tp;
    try {
      const now = Date.now();
      for (const r of results) {
        if (dedupeIds.has(r.tmdbId) || ratedTmdbIds.has(r.tmdbId) || watchlistTmdbIds.has(r.tmdbId) || dismissedTmdbIds.has(String(r.tmdbId))) continue;
        // Ignored picks (not rated, not watchlisted, not dismissed) come
        // back into rotation after ROTATION_DAYS instead of being excluded
        // forever — see the comment on cfinderSeen above.
        const lastShown = seenMap.get(String(r.tmdbId));
        if (lastShown && (now - lastShown) < ROTATION_MS) continue;
        dedupeIds.add(r.tmdbId);
        candidates.push(r);
      }
    } catch (err) {
      throw new Error(`[dedupe] ${err?.message || err}`);
    }
    page += 1;
  }

  let pool = candidates;
  const wantsFranchiseCheck = answers.noFranchise && params.mediaType === 'movie';
  const wantsTasteEnrichment = tasteProfile.ratedCount > 0 || watchlistWithContent.length > 0;
  if (wantsFranchiseCheck || wantsTasteEnrichment) {
    try {
      // Enrich a capped, pre-sorted subset with full TMDb details
      // (keywords, director, collectionId) in one shared pass — the
      // franchise filter and taste-profile scoring both need fields
      // /discover doesn't return, so this fetches details once instead of
      // as two separate passes. Pre-sorted by a cheap genre/popularity-only
      // estimate first, so the capped budget goes to whichever candidates
      // are actually likely to make the final list, not TMDb's raw order.
      const cheapEstimate = (c) => (isPrimaryGenreMatch(c, params.primaryGenreNames) ? 1000 : 0)
        + tasteMatchScore(c, tasteProfile) * 100 + popularityScore(c) / 100;
      const prioritized = [...pool].sort((a, b) => cheapEstimate(b) - cheapEstimate(a));
      const toEnrich = prioritized.slice(0, ENRICH_CHECK_CAP);
      const enrichedById = new Map();
      await Promise.all(toEnrich.map(async (c) => {
        const details = await getTMDbDetails(c.tmdbId, params.mediaType).catch(() => null);
        if (details) enrichedById.set(c.tmdbId, details);
      }));

      if (wantsFranchiseCheck) {
        // Only candidates actually checked (i.e. within the enrichment
        // cap) can be trusted to be sequel-free, so the pool narrows to
        // just those — same trade-off this filter already accepted
        // before taste scoring existed.
        pool = toEnrich
          .filter((c) => !enrichedById.get(c.tmdbId)?.collectionId)
          .map((c) => withEnrichment(c, enrichedById.get(c.tmdbId)));
      } else {
        pool = pool.map((c) => withEnrichment(c, enrichedById.get(c.tmdbId)));
      }
    } catch (err) {
      // Each individual detail fetch above already swallows its own
      // error, so this only fires on something unexpected at the batch
      // level — fall back to the unenriched pool (genre-only taste
      // matching, no franchise filter) rather than failing the whole
      // search over it.
      console.warn('Cfinder: candidate enrichment failed, ranking with what we have', err);
    }
  }

  // Score every candidate on mood-tier fit + personal taste (see
  // services/tasteProfile.js — genre/tag/director affinity learned from
  // ratings and watchlist, no explicit like/dislike buttons needed) minus
  // a dislike penalty, blended with normalized popularity. How much taste
  // vs. popularity matters is set per discovery mode (DISCOVERY_TUNING) —
  // Comfort leans hard into "closest to what you already love," Discover
  // keeps a smaller taste pull and reserves a few genuine wildcards so it
  // doesn't just become a taste-sorted list under a different name.
  let picks;
  try {
    const tuning = DISCOVERY_TUNING[answers.discovery] || DISCOVERY_TUNING.comfort;
    const tasteWeight = tuning.tasteWeight ?? 0.5;
    const popWeight = 1 - tasteWeight;
    const popNormalized = normalizeToPool(pool, popularityScore);

    const scored = pool.map((c, i) => {
      const tierBonus = isPrimaryGenreMatch(c, params.primaryGenreNames) ? 0.3 : 0;
      const taste = tasteMatchScore(c, tasteProfile);
      const dislike = tasteDislikePenalty(c, tasteProfile);
      const score = tierBonus + taste * tasteWeight - dislike * 0.5 + popNormalized[i] * popWeight * 0.7;
      return { candidate: c, score, dislike };
    });

    // Heavily-disliked candidates (strong overlap with something
    // consistently rated low) are excluded outright, not just ranked
    // down — same "show me less of what I hate" a dislike signal gives
    // you elsewhere.
    const ranked = scored.filter((s) => s.dislike < 0.7).sort((a, b) => b.score - a.score);

    const wildcardSlots = Math.min(WILDCARD_SLOTS[answers.discovery] || 0, Math.max(0, desiredCount - 1));
    let finalCandidates;
    if (wildcardSlots > 0 && ranked.length > desiredCount) {
      const top = ranked.slice(0, desiredCount - wildcardSlots);
      const usedIds = new Set(top.map((s) => s.candidate.tmdbId));
      const wildcardPool = ranked.slice(desiredCount - wildcardSlots).filter((s) => !usedIds.has(s.candidate.tmdbId));
      const wildcards = [];
      while (wildcards.length < wildcardSlots && wildcardPool.length > 0) {
        const idx = Math.floor(Math.random() * wildcardPool.length);
        wildcards.push(wildcardPool.splice(idx, 1)[0]);
      }
      finalCandidates = [...top, ...wildcards];
    } else {
      finalCandidates = ranked.slice(0, desiredCount);
    }

    finalCandidates = diversify(finalCandidates, ranked, desiredCount);

    picks = finalCandidates.slice(0, desiredCount).map(({ candidate: c }) => ({
      ...c,
      inWatchlist: watchlistTmdbIds.has(c.tmdbId),
    }));
  } catch (err) {
    throw new Error(`[ranking] ${err?.message || err}`);
  }

  // Best-effort — a failed write here shouldn't fail the search itself,
  // it just means this run's picks might resurface next time.
  recordCfinderSeenIds(userId, picks.map((p) => p.tmdbId)).catch(() => {});

  return { picks, requestedCount: desiredCount, foundFewer: picks.length < desiredCount };
}

// ---- Persisted runs (for "Your Cfinder Recommendations" on Home) ----------
// Separate from sharing — this is just so the PERSON WHO RAN IT can come
// back and see their own results without re-answering the flow, for the
// same 5 days a shared result stays visible to a chat. One doc per run
// (bounded by the 3-per-24h usage cap, so this never grows unbounded);
// Home only ever needs the single most recent non-expired one.
export async function saveCfinderRun(userId, { answers, picks }) {
  const now = Date.now();
  const expiresAt = new Date(now + RUN_EXPIRY_DAYS * 24 * 60 * 60 * 1000);
  const ref = await addDoc(collection(db, 'users', userId, 'cfinderRuns'), {
    answers: stripUndefined(answers),
    picks: picks.map((p) => ({
      tmdbId: p.tmdbId, mediaType: p.mediaType, name: p.name, year: p.year,
      posterUrl: p.posterUrl, tmdbRating: p.tmdbRating, inWatchlist: !!p.inWatchlist,
    })),
    createdAt: serverTimestamp(),
    expiresAt,
  });
  logOperation('write', 'users/cfinderRuns', ref.id);
  return ref.id;
}

// Every run gets its own doc already (see saveCfinderRun) — this just
// reads all of them instead of only the latest one, so Home can show every
// batch from the last 5 days side by side, newest first, and a fresh
// Cfinder run never hides/replaces an earlier one that's still live.
//
// Naturally bounded, so no query limit is needed: usage is capped at
// CFINDER_DAILY_LIMIT runs/day, so even with zero expiry there's at most
// a handful of docs per user at any moment.
//
// Also does the actual cleanup: any run whose expiresAt has passed gets
// deleted here (fire-and-forget, doesn't block returning the active
// list) rather than just being hidden client-side forever — this is a
// client-only app, so this per-read sweep is what actually removes old
// docs instead of relying on a server-side TTL policy.
export async function getActiveCfinderRuns(userId) {
  const snap = await getDocs(
    query(collection(db, 'users', userId, 'cfinderRuns'), orderBy('createdAt', 'desc'))
  );
  logOperation('read', 'users/cfinderRuns', userId);
  const now = Date.now();
  const active = [];
  for (const d of snap.docs) {
    const run = { id: d.id, ...d.data() };
    const expiresAtMs = run.expiresAt?.toDate ? run.expiresAt.toDate().getTime() : new Date(run.expiresAt).getTime();
    if (now >= expiresAtMs) {
      deleteDoc(d.ref).catch(() => {});
    } else {
      active.push(run);
    }
  }
  return active;
}

// ---- Sharing ----------------------------------------------------------------
// A shared result is a small, self-contained snapshot (not a live query) —
// what someone saw is what everyone in the chat sees, even if their own
// ratings/watchlist change afterward. Expires after 5 days: `expiresAt` is
// meant to back a native Firestore TTL policy (configured once via
// `gcloud firestore fields ttls update` / Firebase console on
// cfinderShares.expiresAt — not something a client-only app can set up
// from code) so old shares actually get deleted, not just hidden. Every
// reader ALSO checks expiresAt client-side (see getCfinderShare) since
// Firestore's TTL sweep isn't instant — it can take up to ~24h after the
// timestamp passes, so the app shouldn't rely on the data being gone by
// then even once the policy is configured.
export async function shareCfinderResult({ chatId, senderId, senderName, senderPhotoURL, answers, picks }) {
  const now = Date.now();
  const expiresAt = new Date(now + SHARE_EXPIRY_DAYS * 24 * 60 * 60 * 1000);

  const chatSnap = await getDoc(doc(db, 'chats', chatId));
  logOperation('read', 'chats', chatId);
  const chatData = chatSnap.data() || {};
  const memberIds = chatData.memberIds || [senderId];

  const shareRef = await addDoc(collection(db, 'cfinderShares'), {
    chatId,
    memberIds,
    senderId,
    senderName: senderName || 'Someone',
    answers: stripUndefined(answers),
    // Small denormalized snapshot — poster/name/year/flags only, never the
    // full TMDb payload, so this stays a cheap read for anyone opening it.
    picks: picks.map((p) => ({
      tmdbId: p.tmdbId, mediaType: p.mediaType, name: p.name, year: p.year,
      posterUrl: p.posterUrl, tmdbRating: p.tmdbRating, inWatchlist: !!p.inWatchlist,
    })),
    createdAt: serverTimestamp(),
    expiresAt,
  });
  logOperation('write', 'cfinderShares', shareRef.id);

  await addDoc(collection(db, 'chats', chatId, 'messages'), {
    type: 'cfinder_share',
    shareId: shareRef.id,
    pickCount: picks.length,
    senderId,
    senderName: senderName || 'Someone',
    senderPhotoURL: senderPhotoURL || null,
    createdAt: serverTimestamp(),
    reactions: {},
  });
  logOperation('write', 'chats/messages', chatId);

  await setDoc(doc(db, 'chats', chatId), {
    lastMessage: { text: `🎬 ${senderName || 'Someone'} shared ${picks.length} Cfinder picks`, senderId, senderName: senderName || 'Someone', createdAt: serverTimestamp() },
    updatedAt: serverTimestamp(),
    [`lastRead.${senderId}`]: serverTimestamp(),
  }, { merge: true });
  logOperation('update', 'chats', chatId);

  await notifyChatMembers(chatId, chatData, senderId, senderName, `shared ${picks.length} Cfinder picks`);

  return shareRef.id;
}

export async function getCfinderShare(shareId) {
  const snap = await getDoc(doc(db, 'cfinderShares', shareId));
  logOperation('read', 'cfinderShares', shareId);
  if (!snap.exists()) return { expired: true, share: null };
  const share = { id: snap.id, ...snap.data() };
  const expiresAtMs = share.expiresAt?.toDate ? share.expiresAt.toDate().getTime() : new Date(share.expiresAt).getTime();
  const expired = Date.now() >= expiresAtMs;
  return { expired, share: expired ? null : share };
}
