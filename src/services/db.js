// ============================================================================
// FIRESTORE COST RULES, read this before adding a new read/write pattern.
// Full writeup: FIRESTORE_COST_GUIDELINES.md in the repo root. Short version:
//
// 1. NEVER loop a getDoc()/getDocs() call once per item in an array to fetch
//    "the same kind of thing" for N ids (N+1 reads). Either:
//      - batch it with `where(documentId(), 'in', chunk)` in chunks of 30
//        (see getUsersByIds above), or
//      - denormalize the value you need onto a doc you already have (see
//        ratingCount/ratingSum on content docs), or
//      - use a collectionGroup query instead of fanning out per-parent
//        (see getUserRatings).
// 2. NEVER query a collection with no limit() if it grows unboundedly over
//    the app's lifetime (activity logs, usage logs, messages, etc.). Cap it
//    and paginate/cache instead of reading the whole history every time.
// 3. Every screen-focus / tab-switch handler that re-fetches something is a
//    cost multiplier, it runs constantly, for every user, forever. Cache
//    (in-memory TTL for hot data, AsyncStorage for "check once per day/
//    session" gates) rather than re-fetching on every focus by default.
// 4. Writing usage/audit/telemetry data about an operation should never cost
//    more than the operation itself. If instrumentation is doing its own
//    getDoc/setDoc per logged event, that's a second problem hiding as a
//    monitoring feature (this bit the app once already, see usageLogger.js).
// 5. Before shipping a new read/write path, ask: does its cost scale with
//    total app size (all users, all content, all history) or with the
//    thing the user is actually looking at? If the former, it will exhaust
//    a Spark-plan daily quota quickly even with very few active users,
//    that's the exact failure mode this file was audited and rewritten for.
// ============================================================================
import {
  collection,
  collectionGroup,
  addDoc,
  getDocs,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  serverTimestamp,
  arrayUnion,
  arrayRemove,
  increment,
writeBatch,
  onSnapshot,
  limit,
  startAfter,
  startAt,
  endAt,
  runTransaction,
  documentId,
  Timestamp,
} from 'firebase/firestore';
import { isPartialRating, mergeSeasonRating } from './seasonRatings';
import * as FileSystem from 'expo-file-system/legacy';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { db, auth } from './firebase';
import { sendPushNotifications } from './notifications';
import { logEvent } from './analytics';
import { logOperation } from './usageLogger';
import { getTrending } from './tmdb';
import { captureException } from './errorReporting';

// Note on Firestore usage logging (see usageLogger.js): every named
// operation below calls logOperation() once per logical call, e.g.
// getAllContent() logs ONE read, not one per document returned. High-
// frequency, low-value presence signals (typing indicators, "active chat"
// pings) and realtime onSnapshot listeners are deliberately NOT logged
// here, since logging every snapshot re-fire would itself become the
// biggest source of Firestore writes in the app.

const CLOUDINARY_CLOUD_NAME = 'mwg90ii5';
const CLOUDINARY_UPLOAD_PRESET = 'Cinewood';

// Uploads a local image (from image picker) to Cloudinary and returns a
// shared URL that every friend can see (free, no card needed).
// Uses base64 encoding to reliably handle both content:// (Android) and
// file:// (iOS) URIs, the raw-URI FormData approach silently fails on many devices.
export async function uploadThumbnail(localUri) {
  const base64 = await FileSystem.readAsStringAsync(localUri, { encoding: 'base64' });

  const ext = localUri.split('?')[0].split('.').pop()?.toLowerCase() ?? 'jpg';
  const mime =
    ext === 'png' ? 'image/png'
    : ext === 'webp' ? 'image/webp'
    : ext === 'heic' || ext === 'heif' ? 'image/heic'
    : 'image/jpeg';

  const formData = new FormData();
  formData.append('file', `data:${mime};base64,${base64}`);
  formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`,
    { method: 'POST', body: formData }
  );
  const data = await response.json();
  if (!data.secure_url) throw new Error(data.error?.message || 'Image upload failed');
  return data.secure_url;
}

const MAX_PROFILE_PHOTO_BYTES = 2 * 1024 * 1024; // 2MB

export async function uploadProfilePicture(localUri) {
  const info = await FileSystem.getInfoAsync(localUri);
  if (info.exists && info.size > MAX_PROFILE_PHOTO_BYTES) {
    throw new Error('Image is too large. Please choose one under 2MB.');
  }

  const base64 = await FileSystem.readAsStringAsync(localUri, { encoding: 'base64' });
  const ext = localUri.split('?')[0].split('.').pop()?.toLowerCase() ?? 'jpg';
  const mime =
    ext === 'png' ? 'image/png'
    : ext === 'webp' ? 'image/webp'
    : ext === 'heic' || ext === 'heif' ? 'image/heic'
    : 'image/jpeg';

  const formData = new FormData();
  formData.append('file', `data:${mime};base64,${base64}`);
  formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`,
    { method: 'POST', body: formData }
  );
  const data = await response.json();
  if (!data.secure_url) throw new Error(data.error?.message || 'Photo upload failed');
  return data.secure_url;
}
// --- Content ---

// getAllContent()/getAllRatings() are relied on across the app (recommendations
// scoring, IMDb import dedup, local search) to see EVERY title/rating, not a
// page of them, so this isn't paginated the way an infinite-scroll list would
// be. Instead: a short in-memory TTL cache so the several screens that mount
// around the same time (Home, Explore, Profile, recommendations) don't each
// trigger their own full-collection read, plus scoped queries (below) for
// lookups that don't actually need everything. Cache is invalidated on writes
// so new content/ratings never take up to CONTENT_CACHE_TTL_MS to appear.
const CONTENT_CACHE_TTL_MS = 60 * 1000;
let contentCache = { data: null, ts: 0 };
let ratingsCache = { data: null, ts: 0 };

// getRecentActivity() feeds "Friends Rated Recently" on Home, it used to
// read the ENTIRE activity collection with no limit at all, so its cost grew
// forever as the app aged, on every Home focus. Capped + short-TTL cached.
const ACTIVITY_CACHE_TTL_MS = 2 * 60 * 1000;
const RECENT_ACTIVITY_LIMIT = 200;
let recentActivityCache = { data: null, ts: 0 };

// getPeopleOnCinewood() is a full `users` collection scan, can't avoid the
// scan itself without a paid index, but caching it briefly means opening
// that screen twice in a row (or several friends opening it around the same
// time) doesn't re-pay the full scan each time.
const PEOPLE_CACHE_TTL_MS = 2 * 60 * 1000;
let peopleCache = { data: null, ts: 0 };

// Title details used by rating lists. Without this every profile visit read
// one document per rated title all over again.
const listContent = new Map();
const LIST_CONTENT_TTL_MS = 10 * 60 * 1000;

function getListContent(contentId) {
  const hit = listContent.get(contentId);
  if (hit && Date.now() - hit.ts < LIST_CONTENT_TTL_MS) return hit.promise;
  const promise = getContentById(contentId);
  listContent.set(contentId, { ts: Date.now(), promise });
  promise.catch(() => listContent.delete(contentId));
  return promise;
}

function invalidateContentCache() {
  contentCache = { data: null, ts: 0 };
  listContent.clear();
}
function invalidateRatingsCache() { ratingsCache = { data: null, ts: 0 }; }

// Lets ProfileScreen skip its three-read refetch (ratings/friends/watchlist)
// on focus when nothing has actually changed since it last loaded, instead
// of re-reading unconditionally every time the tab regains focus (see
// FIRESTORE_COST_GUIDELINES "aggregation read every time" pattern, this is
// the same shape, just for a per-user read set instead of a global one).
// A version bump, not a TTL: a blind timer would either refetch too often
// (defeating the point) or risk showing stale stats right after the user
// rates/removes something and taps back to Profile within the window. Bumped
// by every write that changes what Profile's three reads would return.
let myRatingsVersion = 0;
export function bumpMyRatingsVersion() { myRatingsVersion += 1; }
export function getMyRatingsVersion() { return myRatingsVersion; }

// getRatingsForContent() used to re-read every rating doc for a title from
// scratch on every single ContentDetailScreen mount, including just
// scrolling to a title, backing out, and opening it again a few seconds
// later with nothing having changed. That's the "opening it and just
// looking adds a lot of reads" bug: for a popular title with dozens/hundreds
// of ratings, each glance re-billed the whole list. Short TTL cache, keyed
// per title, invalidated immediately by any write that actually changes that
// title's ratings (add/edit/delete a rating, like/dislike a review) so nothing
// ever goes stale for longer than a few seconds, it only skips re-fetching
// when the data provably hasn't changed.
const RATINGS_FOR_CONTENT_TTL_MS = 45 * 1000;
const ratingsForContentCache = new Map(); // contentId -> { data, ts }
function invalidateRatingsForContent(contentId) { ratingsForContentCache.delete(contentId); }

// getFriends() is read on nearly every ContentDetailScreen open (to badge
// friends' reviews) but a friend list changes rarely, caching it briefly
// means repeatedly opening titles back-to-back doesn't re-read the whole
// friends subcollection each time. Invalidated on accept/remove so a new
// friend shows up without waiting out the TTL.
const FRIENDS_CACHE_TTL_MS = 2 * 60 * 1000;
const friendsCache = new Map(); // userId -> { data, ts }
export function invalidateFriendsCache(userId) { friendsCache.delete(userId); }

export async function addContent({ name, thumbnailUrl, year, genres, addedBy, tmdbId, overview, mediaType, tmdbRating }) {
  const ref = await addDoc(collection(db, 'content'), {
    name,
    thumbnailUrl: thumbnailUrl || null,
    year,
    genres,
    addedBy,
    tmdbId: tmdbId || null,
    overview: overview || null,
    mediaType: mediaType || null,
    tmdbRating: tmdbRating ?? null,
    createdAt: serverTimestamp(),
  });
  invalidateContentCache();
  logEvent('add_content', { media_type: mediaType || 'unknown' });
  logOperation('write', 'content', ref.id);
  return ref;
}

// "Look up by tmdbId, create if missing" used to be duplicated across ~9
// screens (TMDbSearchScreen, AddToListScreen, ActorScreen, ContentDetail,
// etc.), each doing its own getContentByTmdbId() read followed by its own
// addContent() write with no transaction between them. Two near-
// simultaneous adds of the same title (two different users tapping the
// same search result at once, most plausibly) could pass the "does it
// exist" check on both before either write lands, creating two separate
// content docs for the same TMDb id, duplicate ratings/watchlist entries
// split across them, wrong-looking counts, etc.
//
// Firestore transactions can only read by direct document reference, not
// by query, so a transaction can't re-run getContentByTmdbId's
// where('tmdbId','==',...) query internally. That's what makes a
// deterministic id (`${mediaType}_${tmdbId}`) the only approach that
// actually closes the race here, not just a smaller window: two
// concurrent calls for the same title resolve to the same document
// reference, so Firestore's own transaction retry guarantees exactly one
// write wins and the other transaction's re-read sees it and returns the
// existing doc instead of creating a duplicate.
//
// Content docs created before this existed still have their original
// auto-generated ids, nothing here renames or migrates them, so the
// initial query-based lookup stays as the fast path and as the thing that
// finds those older docs. The deterministic id only ever applies to docs
// created going forward, through this function.
export async function ensureContentDoc({ tmdbId, mediaType, name, thumbnailUrl, backdropUrl, year, genres, addedBy, overview, tmdbRating }) {
  const existing = await getContentByTmdbId(tmdbId, mediaType);
  if (existing) return { id: existing.id, ...existing, _created: false };

  const deterministicId = `${mediaType === 'tv' ? 'tv' : 'movie'}_${tmdbId}`;
  const ref = doc(db, 'content', deterministicId);
  const result = await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists()) return { id: snap.id, ...snap.data(), _created: false };
    const data = {
      name,
      thumbnailUrl: thumbnailUrl || null,
      backdropUrl: backdropUrl || null,
      year,
      genres: genres || [],
      addedBy,
      tmdbId: String(tmdbId),
      overview: overview || null,
      mediaType: mediaType || null,
      tmdbRating: tmdbRating ?? null,
      createdAt: serverTimestamp(),
    };
    tx.set(ref, data);
    return { id: deterministicId, ...data, _created: true };
  });
  invalidateContentCache();
  if (result._created) {
    logEvent('add_content', { media_type: mediaType || 'unknown' });
    logOperation('write', 'content', deterministicId);
  }
  return result;
}

// Backfills tmdbRating on a content doc added before this field existed,
// same pattern as updateContentRuntime, called opportunistically whenever a
// screen already has the TMDB details in hand (e.g. ContentDetailScreen)
// rather than as a dedicated migration pass.
export async function updateContentTmdbRating(contentId, tmdbRating) {
  await updateDoc(doc(db, 'content', contentId), { tmdbRating });
  invalidateContentCache();
  logOperation('write', 'content', contentId);
}

// Scoped query instead of fetching the whole content collection, this is
// called on every poster tap across Home/Explore/AttachContent, so pulling
// everything just to .find() one doc was the single biggest avoidable read.
// TMDb numbers movies and series separately, so one id can be two different
// titles (1891 is both The Empire Strikes Back and Rome). The type must match.
export async function getContentByTmdbId(tmdbId, mediaType = null) {
  const q = query(collection(db, 'content'), where('tmdbId', '==', String(tmdbId)), limit(5));
  const snap = await getDocs(q);
  logOperation('read', 'content');
  if (snap.empty) return null;
  const typeOf = (d) => d.data().mediaType || (/^(tv|movie)_/.exec(d.id)?.[1] ?? null);
  // Old docs with no recorded type are still accepted when nothing contradicts.
  const d = mediaType
    ? snap.docs.find((x) => typeOf(x) === mediaType) || snap.docs.find((x) => !typeOf(x))
    : snap.docs[0];
  return d ? { id: d.id, ...d.data() } : null;
}

// Cursor-based page of content, newest first. Not used anywhere yet, added
// for a future "browse all titles" screen so it doesn't have to be bolted on
// later. `cursor` is the `nextCursor` from a previous call; omit for page 1.
export async function getContentPage({ pageSize = 20, cursor = null } = {}) {
  const clauses = [collection(db, 'content'), orderBy('createdAt', 'desc')];
  if (cursor) clauses.push(startAfter(cursor));
  clauses.push(limit(pageSize));
  const snap = await getDocs(query(...clauses));
  logOperation('read', 'content');
  return {
    items: snap.docs.map((d) => ({ id: d.id, ...d.data() })),
    nextCursor: snap.docs.length ? snap.docs[snap.docs.length - 1] : null,
    hasMore: snap.docs.length === pageSize,
  };
}

export async function updateContentThumbnail(contentId, thumbnailUrl) {
  const ref = doc(db, 'content', contentId);
  await updateDoc(ref, { thumbnailUrl });
  invalidateContentCache();
  logOperation('update', 'content', contentId);
}

// Backfills a title's runtime the first time someone opens its detail page
// (TMDb doesn't give us this at add-time without an extra fetch per title).
// Powers Profile's "hours watched" stat.
export async function updateContentRuntime(contentId, runtimeMinutes) {
  if (!runtimeMinutes) return;
  const ref = doc(db, 'content', contentId);
  await updateDoc(ref, { runtimeMinutes });
  invalidateContentCache();
  logOperation('update', 'content', contentId);
}

// Same lazy-backfill-on-view pattern as updateContentRuntime, for the v2
// badge system's TMDb metadata (Franchise Fanatic, Hidden Gem Hunter,
// Director's Cut) plus `keywords` for tag-based taste learning (see
// services/tasteProfile.js), TMDb's own free-text keywords ("psychological",
// "dysfunctional family", etc.), the same ones ContentDetailScreen already
// shows in its "Tags" section. Small scalar/array-of-strings fields only,
// never the full TMDb response (a collection's movie list, full credits,
// etc. stay in tmdb.js's in-memory cache, not here) per the "don't store
// huge TMDb responses in Firestore" requirement.
export async function updateContentTmdbMeta(contentId, meta) {
  const updates = {};
  if (meta.collectionId != null) updates.collectionId = meta.collectionId;
  if (meta.collectionName) updates.collectionName = meta.collectionName;
  if (meta.popularity != null) updates.popularity = meta.popularity;
  if (meta.voteCount != null) updates.voteCount = meta.voteCount;
  if (meta.releaseDate) updates.releaseDate = meta.releaseDate;
  if (meta.director) updates.director = meta.director;
  if (meta.keywords?.length) updates.keywords = meta.keywords.map((k) => k.name || k).slice(0, 10);
  if (Object.keys(updates).length === 0) return;
  await updateDoc(doc(db, 'content', contentId), updates);
  invalidateContentCache();
  logOperation('update', 'content', contentId);
}

export async function getAllContent({ force = false } = {}) {
  if (!force && contentCache.data && Date.now() - contentCache.ts < CONTENT_CACHE_TTL_MS) {
    return contentCache.data;
  }
  const q = query(collection(db, 'content'), orderBy('createdAt', 'desc'));
  const snap = await getDocs(q);
  logOperation('read', 'content');
  const data = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  contentCache = { data, ts: Date.now() };
  return data;
}

export async function getContentById(contentId) {
  const ref = doc(db, 'content', contentId);
  const snap = await getDoc(ref);
  logOperation('read', 'content', contentId);
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

// Delete content and all its subcollections (ratings + comments)
export async function deleteContent(contentId) {
  const ratingsSnap = await getDocs(collection(db, 'content', contentId, 'ratings'));
  for (const rDoc of ratingsSnap.docs) {
    const commentsSnap = await getDocs(
      collection(db, 'content', contentId, 'ratings', rDoc.id, 'comments')
    );
    for (const cDoc of commentsSnap.docs) await deleteDoc(cDoc.ref);
    await deleteDoc(rDoc.ref);
  }
  await deleteDoc(doc(db, 'content', contentId));
  invalidateContentCache();
  invalidateRatingsCache();
  logOperation('delete', 'content', contentId);
}

// Search for content with the same name (case-insensitive). Returns matching docs.
export async function searchContentByName(name) {
  const all = await getAllContent();
  const lower = name.trim().toLowerCase();
  return all.filter((c) => c.name?.trim().toLowerCase() === lower);
}

// --- Ratings (one per user per content, editable) ---
// ratingCount/ratingSum are denormalized onto the content doc itself here so
// "Top Rated in Genre" scoring can read them straight off getAllContent()
// instead of separately reading every title's ratings subcollection (that
// used to cost N reads for N titles on every Home tab focus, the single
// biggest avoidable read cost in the app).
// One rating per person per title. A double tap or a stale screen can call
// addRating again, which used to create a second doc for the same title.
const pendingAdds = new Map();

export function addRating(payload) {
  const key = `${payload.contentId}:${payload.userId}`;
  if (pendingAdds.has(key)) return pendingAdds.get(key);
  const task = addOrUpdateRating(payload).finally(() => pendingAdds.delete(key));
  pendingAdds.set(key, task);
  return task;
}

async function findRatingDocs(contentId, userId) {
  const snap = await getDocs(query(collection(db, 'content', contentId, 'ratings'), where('userId', '==', userId)));
  logOperation('read', 'content/ratings');
  return snap?.docs || [];
}

async function addOrUpdateRating(payload) {
  const [existing] = await findRatingDocs(payload.contentId, payload.userId);
  if (!existing) return createRating(payload);
  // Already rated: update that doc, without wiping a review with blanks.
  const { contentId, userId, userName, badgeMeta, predictedStars, predictionCorrect, ...fields } = payload;
  const updates = Object.fromEntries(Object.entries(fields).filter(([, v]) => v != null && v !== ''));
  await editRating(contentId, existing.id, updates);
  return existing.ref;
}

async function createRating({
  contentId, userId, userName, stars, recommendPercent, review, spoiler,
  badgeMeta, predictedStars, predictionCorrect, seasonRatings, knownSeasons, seasonRuntimes,
  visibility, visibilityUserIds,
}) {
  const ratingRef = doc(collection(db, 'content', contentId, 'ratings'));
  const contentRef = doc(db, 'content', contentId);
  // 'none' ("No one") is the one visibility level that's fully private,
  // it must never touch the title's public average (ratingCount/
  // ratingSum, read by every viewer) and the caller (ContentDetailScreen)
  // skips recordRatingAdded/badge evaluation for it entirely, so it also
  // never touches the rater's own watch hours, titles-rated count, or
  // badges. The other three levels (everyone / everyone-except / no-one-
  // except) only restrict WHO can see it, they still count normally.
  const isFullyPrivate = visibility === 'none';
  await runTransaction(db, async (tx) => {
    tx.set(ratingRef, {
      userId,
      userName,
      stars,
      recommendPercent: recommendPercent ?? null,
      review: review || null,
      spoiler: !!spoiler,
      edited: false,
      createdAt: serverTimestamp(),
      // Rating visibility (see RatingPrivacyScreen.js), 'everyone' when
      // absent, for every rating written before this feature existed.
      visibility: visibility || 'everyone',
      visibilityUserIds: visibilityUserIds || [],
      // Optional, set once at creation:
      //   badgeMeta, the handful of point-in-time facts that can't be
      //     re-derived after the fact (wasFirstToRate, wasInWatchlist,
      //     isHotTake, collectionKey), used by recomputeAndPersistBadgeStats
      //     when this rating is later removed, everything else about a
      //     removed rating's contribution (genres, decade, director, ...)
      //     is recomputed fresh from the user's remaining ratings instead
      //     of relying on stored deltas. See services/badges.js.
      //   predictedStars/predictionCorrect, Movie Psychic's optional
      //     pre-rating guess, resolved against `stars` the moment this
      //     rating is created (see services/predictions.js). Kept on the
      //     rating doc (not a separate collection) so "how close were
      //     you" can render under the rating indefinitely, without a
      //     second read.
      //   seasonRatings, { "1": 7, "2": 6, ... } when the person chose
      //     "rate each season" for a show (see SeasonRatingModal). `stars`
      //     is still the single number every other feature in the app
      //     already knows how to use (badges, leaderboard, activity), the
      //     average of these, rounded to 1 decimal. This is only kept
      //     alongside it so re-opening the rating can show/edit the
      //     per-season breakdown instead of losing it back into one slider.
      ...(badgeMeta ? { badgeMeta } : {}),
      ...(predictedStars != null ? { predictedStars, predictionCorrect: !!predictionCorrect } : {}),
      //   knownSeasons / seasonRuntimes, only alongside seasonRatings: the
      //     seasons that existed when rating started, and each one's watch
      //     minutes. They are what lets a show be rated a few seasons at a
      //     time (a show with a known season still unrated is "partial"),
      //     and what keeps watch hours per rated season. See
      //     services/seasonRatings.js.
      ...(seasonRatings ? { seasonRatings } : {}),
      ...(seasonRatings && knownSeasons ? { knownSeasons } : {}),
      ...(seasonRatings && seasonRuntimes ? { seasonRuntimes } : {}),
    });
    if (!isFullyPrivate) {
      tx.set(contentRef, { ratingCount: increment(1), ratingSum: increment(stars) }, { merge: true });
    }
  });
  invalidateRatingsCache();
  invalidateContentCache();
  invalidateRatingsForContent(contentId);
  bumpMyRatingsVersion();
  logEvent('add_rating', { stars });
  logOperation('write', 'content/ratings', ratingRef.id);
  return ratingRef;
}

// Small follow-up write for the (rare) case badgeMeta/prediction data
// isn't ready in time to include on the initial addRating (e.g. the
// recordRatingAdded round trip resolves after the optimistic UI already
// fired). Same allow-create-time-fields-freely rule already covers this
// as an update, since it only ever targets the rating's own author.
export async function attachRatingBadgeMeta(contentId, ratingId, fields) {
  if (!fields || Object.keys(fields).length === 0) return;
  await updateDoc(doc(db, 'content', contentId, 'ratings', ratingId), fields);
  invalidateRatingsCache();
  invalidateRatingsForContent(contentId);
  logOperation('update', 'content/ratings', ratingId);
}

export async function editRating(contentId, ratingId, updates) {
  // FIX: callers (e.g. ContentDetailScreen's submitRating / ChatContentCard's
  // submitRating, both reached from SeasonRatingModal's season-averaging
  // flow) can pass `recommendPercent: undefined`, a per-season rating has
  // no "would you recommend" percent to average, so the field comes through
  // present-but-unset rather than omitted. Firestore's Transaction.update()
  // rejects any field with a literal `undefined` value outright ("Failed to
  // save rating... Unsupported field value: undefined"), so every undefined
  // key is stripped here, once, for every caller, rather than requiring
  // each call site to remember to do this itself. A key that's genuinely
  // meant to be cleared should be set to `null`, same convention addRating
  // already uses for this exact field.
  const cleanUpdates = Object.fromEntries(
    Object.entries(updates).filter(([, v]) => v !== undefined)
  );
  const ratingRef = doc(db, 'content', contentId, 'ratings', ratingId);
  const contentRef = doc(db, 'content', contentId);
  let finalSeason = null;
  let finalStars = null;
  await runTransaction(db, async (tx) => {
    const ratingSnap = await tx.get(ratingRef);
    const oldData = ratingSnap.exists() ? ratingSnap.data() : {};
    const oldStars = oldData.stars || 0;
    // Per-season ratings are merged into what is already stored instead of
    // replacing it, and the average is worked out here from the merged
    // result. That way a stale screen (or a second device) can never drop a
    // season someone else just rated. knownSeasons only grows by seasons that
    // were actually rated, so a season that airs after a show was finished
    // does not turn it back into a partial rating.
    const writeUpdates = { ...cleanUpdates };
    finalSeason = null;
    if (cleanUpdates.seasonRatings) {
      const merged = mergeSeasonRating({
        oldRating: oldData,
        seasonRatings: cleanUpdates.seasonRatings,
        seasonRuntimes: cleanUpdates.seasonRuntimes,
        knownSeasons: cleanUpdates.knownSeasons,
      });
      writeUpdates.seasonRatings = merged.seasonRatings;
      writeUpdates.knownSeasons = merged.knownSeasons;
      writeUpdates.seasonRuntimes = merged.seasonRuntimes;
      writeUpdates.stars = merged.stars;
      finalSeason = {
        seasonRatings: merged.seasonRatings,
        knownSeasons: merged.knownSeasons,
        seasonRuntimes: merged.seasonRuntimes,
      };
    }
    const newStars = writeUpdates.stars != null ? writeUpdates.stars : oldStars;
    finalStars = newStars;
    const wasPrivate = oldData.visibility === 'none';
    // Visibility isn't always part of this update (ReviewCard's edits
    // never touch it), only treat it as changing if the caller actually
    // passed a new value.
    const isPrivate = cleanUpdates.visibility !== undefined ? cleanUpdates.visibility === 'none' : wasPrivate;
    tx.update(ratingRef, { ...writeUpdates, edited: true });

    if (wasPrivate && !isPrivate) {
      // Went private -> public: this rating now needs to start counting
      // toward the title's public average, as if it were just added.
      tx.set(contentRef, { ratingCount: increment(1), ratingSum: increment(newStars) }, { merge: true });
    } else if (!wasPrivate && isPrivate) {
      // Went public -> private: pull it back out of the public average,
      // as if it were removed.
      tx.set(contentRef, { ratingCount: increment(-1), ratingSum: increment(-oldStars) }, { merge: true });
    } else if (!wasPrivate && !isPrivate && writeUpdates.stars != null && writeUpdates.stars !== oldStars) {
      tx.set(contentRef, { ratingSum: increment(writeUpdates.stars - oldStars) }, { merge: true });
    }
    // Both private, or both public with no star change: nothing to adjust.
  });
  invalidateRatingsCache();
  invalidateContentCache();
  invalidateRatingsForContent(contentId);
  bumpMyRatingsVersion();
  logOperation('update', 'content/ratings', ratingId);
  // What was actually stored, for callers that need to update stats from it.
  return { stars: finalStars, ...(finalSeason || {}) };
}

// Removes a single rating (and its comment thread), the "Remove my
// rating" action on a content page. Same cleanup clearUserLibrary does
// per-rating when wiping an entire account, just for one title instead of
// all of them.
export async function deleteRating(contentId, ratingId) {
  // Also clear any older duplicate by the same person, or it would reappear.
  const ownerSnap = await getDoc(doc(db, 'content', contentId, 'ratings', ratingId));
  const ownerId = ownerSnap?.exists() ? ownerSnap.data().userId : null;
  const others = ownerId ? (await findRatingDocs(contentId, ownerId)).filter((d) => d.id !== ratingId) : [];
  for (const other of others) await deleteOneRating(contentId, other.id);
  await deleteOneRating(contentId, ratingId);
}

async function deleteOneRating(contentId, ratingId) {
  const commentsSnap = await getDocs(
    collection(db, 'content', contentId, 'ratings', ratingId, 'comments')
  );
  logOperation('read', 'content/ratings/comments');
  if (!commentsSnap.empty) {
    const commentsBatch = writeBatch(db);
    commentsSnap.docs.forEach((c) => commentsBatch.delete(c.ref));
    await commentsBatch.commit();
  }

  const ratingRef = doc(db, 'content', contentId, 'ratings', ratingId);
  const contentRef = doc(db, 'content', contentId);
  await runTransaction(db, async (tx) => {
    const ratingSnap = await tx.get(ratingRef);
    if (!ratingSnap.exists()) return;
    const data = ratingSnap.data();
    const stars = data.stars || 0;
    tx.delete(ratingRef);
    // A private rating was never added to the public average in the
    // first place (see addRating above), don't subtract it either.
    if (data.visibility !== 'none') {
      tx.set(contentRef, { ratingCount: increment(-1), ratingSum: increment(-stars) }, { merge: true });
    }
  });
  invalidateRatingsCache();
  invalidateContentCache();
  invalidateRatingsForContent(contentId);
  bumpMyRatingsVersion();
  logOperation('delete', 'content/ratings', ratingId);
}

// One-time migration: computes ratingCount/ratingSum for every content doc
// from its actual ratings subcollection, and writes only the ones that are
// missing/wrong. Needed once after the denormalization above shipped,
// since ratings written before that point never touched those fields.
// This IS the expensive N-reads-for-N-titles scan the rest of this file was
// rewritten to avoid, that's fine here because it only ever runs once,
// triggered manually by a developer from the Firestore Usage screen, not on
// any user-facing hot path.
export async function backfillRatingStats(onProgress) {
  const allContent = await getAllContent({ force: true });
  const updates = [];

  for (let i = 0; i < allContent.length; i++) {
    const c = allContent[i];
    const ratingsSnap = await getDocs(collection(db, 'content', c.id, 'ratings'));
    logOperation('read', 'content/ratings');
    const count = ratingsSnap.size;
    const sum = ratingsSnap.docs.reduce((s, d) => s + (d.data().stars || 0), 0);
    if (count !== (c.ratingCount || 0) || sum !== (c.ratingSum || 0)) {
      updates.push({ id: c.id, ratingCount: count, ratingSum: sum });
    }
    if (onProgress) onProgress(i + 1, allContent.length);
  }

  for (let i = 0; i < updates.length; i += 400) {
    const chunk = updates.slice(i, i + 400);
    const batch = writeBatch(db);
    chunk.forEach((u) => {
      batch.set(doc(db, 'content', u.id), { ratingCount: u.ratingCount, ratingSum: u.ratingSum }, { merge: true });
    });
    await batch.commit();
    logOperation('write', 'content', `backfill_${i}`);
  }

  invalidateContentCache();
  return { scanned: allContent.length, updated: updates.length };
}

export async function getRatingsForContent(contentId, { force = false } = {}) {
  const cached = ratingsForContentCache.get(contentId);
  if (!force && cached && Date.now() - cached.ts < RATINGS_FOR_CONTENT_TTL_MS) {
    return cached.data;
  }
  const q = query(collection(db, 'content', contentId, 'ratings'), orderBy('createdAt', 'desc'));
  const snap = await getDocs(q);
  logOperation('read', 'content/ratings');
  const data = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  ratingsForContentCache.set(contentId, { data, ts: Date.now() });
  return data;
}

// Every rating, across every title, in one shot, but as N *parallel* reads
// instead of a collection-group query, since collection-group reads need a
// security rule that explicitly allows them and this avoids requiring one.
// Still turns what used to be N *sequential* awaits into N concurrent ones,
// which is the change that actually fixed the slow-loading carousels.
// Pass in `allContent` if you already fetched it, to skip a duplicate query.
export async function getAllRatings(allContent, { force = false } = {}) {
  if (!force && ratingsCache.data && Date.now() - ratingsCache.ts < CONTENT_CACHE_TTL_MS) {
    return ratingsCache.data;
  }
  const contentList = allContent || (await getAllContent());
  const perContent = await Promise.all(
    contentList.map((c) =>
      getRatingsForContent(c.id)
        .then((ratings) => ratings.map((r) => ({ ...r, contentId: c.id })))
        .catch(() => [])
    )
  );
  const data = perContent.flat();
  ratingsCache = { data, ts: Date.now() };
  return data;
}

// Get all ratings by a specific user across all content, a single
// collection-group query (1 read) instead of scanning every title's
// ratings subcollection (N reads for N titles, regardless of how many the
// user actually rated). Pass `allContent` if you already have it fetched
// (e.g. recommendations.js) to skip the per-title content lookups below.
// completeOnly drops per-season ratings that still have a known season
// unrated, for anything that describes someone's taste or finished titles
// (taste profile, recommendations, compatibility, the movie/show split).
// Screens that list what someone has rated leave it off and show those
// ratings with a "not finished" marker instead.
export async function getUserRatings(userId, { allContent, viewerId, completeOnly = false } = {}) {
  const q = query(collectionGroup(db, 'ratings'), where('userId', '==', userId));
  const snap = await getDocs(q);
  logOperation('read', 'content/ratings');
  if (snap.empty) return [];

  let contentById;
  if (allContent) {
    contentById = new Map(allContent.map((c) => [c.id, c]));
  } else {
    const contentIds = [...new Set(snap.docs.map((d) => d.ref.parent.parent.id))];
    const contentDocs = await Promise.all(contentIds.map((id) => getListContent(id)));
    contentById = new Map(contentDocs.filter(Boolean).map((c) => [c.id, c]));
  }

  const results = [];
  snap.docs.forEach((d) => {
    const contentId = d.ref.parent.parent.id;
    const content = contentById.get(contentId);
    if (!content) return;
    const rating = { id: d.id, ...d.data() };
    // Only applied when fetching someone ELSE's ratings (viewerId passed
    // and different from userId), a user always sees 100% of their own,
    // private ones included (see RatingPrivacyScreen.js's spec: visible to
    // the rater, hidden per their chosen visibility from everyone else).
    if (viewerId !== undefined && viewerId !== userId && !canViewRating(rating, viewerId)) return;
    if (completeOnly && isPartialRating(rating)) return;
    results.push({ content, rating });
  });
  // Older data can hold two ratings for one title. Keep the newest only, so
  // lists never get two items with the same key.
  const ms = (r) => r.createdAt?.seconds || 0;
  const byTitle = new Map();
  results.forEach((item) => {
    const kept = byTitle.get(item.content.id);
    if (!kept || ms(item.rating) > ms(kept.rating)) byTitle.set(item.content.id, item);
  });
  return [...byTitle.values()];
}

// Keys for every title the user has rated, used by the person profile to
// show "you have rated X of their titles". Typed keys ("movie:123" or
// "tv:123") are used because TMDb reuses the same numeric id for a movie and
// a show. Content docs saved without a media type get an "any:" key instead,
// and callers check both. Cached against the ratings version, so it is only
// rebuilt after the user's ratings actually change.
let myRatedKeysCache = { uid: null, version: -1, keys: null };

export function ratedTitleKey(mediaType, tmdbId) {
  return `${mediaType === 'tv' ? 'tv' : 'movie'}:${tmdbId}`;
}

export async function getMyRatedTitleKeys(userId) {
  if (!userId) return new Set();
  if (myRatedKeysCache.keys && myRatedKeysCache.uid === userId && myRatedKeysCache.version === myRatingsVersion) {
    return myRatedKeysCache.keys;
  }
  const allContent = await getAllContent();
  const pairs = await getUserRatings(userId, { allContent });
  const keys = new Set();
  pairs.forEach(({ content }) => {
    if (content?.tmdbId == null) return;
    if (content.mediaType === 'tv' || content.mediaType === 'movie') keys.add(ratedTitleKey(content.mediaType, content.tmdbId));
    else keys.add(`any:${content.tmdbId}`);
  });
  myRatedKeysCache = { uid: userId, version: myRatingsVersion, keys };
  return keys;
}

// Whether `viewerId` is allowed to see `rating`, per its own visibility
// setting (see RatingPrivacyScreen.js / addRating above). The rater always
// passes for their own rating. Applied at every read site that can show
// one person's rating to someone else: getUserRatings (profile/ratings
// grid), getFriendsReviewsFeed (Home), and getRatingsForContent's callers
// (a title's own review list).
export function canViewRating(rating, viewerId) {
  if (!rating) return false;
  if (rating.userId === viewerId) return true;
  const visibility = rating.visibility || 'everyone';
  if (visibility === 'everyone') return true;
  if (visibility === 'none') return false;
  if (visibility === 'exceptList') return !(rating.visibilityUserIds || []).includes(viewerId);
  if (visibility === 'onlyList') return (rating.visibilityUserIds || []).includes(viewerId);
  return true;
}
  // Every rating by a user (across every title) plus their whole watchlist,
// permanently deleted. Used by Settings → Cinewood Library → "Clear all".
// Deletes the rating docs themselves and their comment subcollections (same
// cleanup deleteContent() already does per-rating), never the underlying
// content docs, since other people may still have their own ratings on them.
export async function clearUserLibrary(userId) {
  const [userRatings, watchlistSnap] = await Promise.all([
    getUserRatings(userId),
    getDocs(collection(db, 'users', userId, 'watchlist')),
  ]);
  logOperation('read', 'users/watchlist');

  const refsToDelete = [];
  for (const { content, rating } of userRatings) {
    const commentsSnap = await getDocs(
      collection(db, 'content', content.id, 'ratings', rating.id, 'comments')
    );
    commentsSnap.docs.forEach((c) => refsToDelete.push(c.ref));
    refsToDelete.push(doc(db, 'content', content.id, 'ratings', rating.id));
  }
  watchlistSnap.docs.forEach((d) => refsToDelete.push(d.ref));

  // Firestore batches cap at 500 writes, chunk defensively for large libraries.
  const CHUNK_SIZE = 450;
  for (let i = 0; i < refsToDelete.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    refsToDelete.slice(i, i + CHUNK_SIZE).forEach((ref) => batch.delete(ref));
    await batch.commit();
  }
  if (refsToDelete.length > 0) logOperation('delete', 'content/ratings');

  return { ratingsDeleted: userRatings.length, watchlistDeleted: watchlistSnap.docs.length };
}

// --- User profiles (needed so we know who to notify) ---
  export async function ensureUserProfile(user) {
    if (!user) return;
    const ref = doc(db, 'users', user.uid);
    const profileUpdate = {
      name: user.displayName || 'Someone',
      email: user.email || null,
      photoURL: user.photoURL || null,
      // Real account-creation timestamp from Firebase Auth itself (not
      // "first login after we shipped this field"), same value every
      // time, so it's safe to just always re-merge it. This is what makes
      // Founding Member correct retroactively for existing accounts.
      joinedAt: user.metadata?.creationTime || null,
    };
    let created = false;
    await runTransaction(db, async (tx) => {
      const profileSnap = await tx.get(ref);
      created = !profileSnap.exists();
      const update = { ...profileUpdate };
      // Only a genuinely new profile should be asked to complete onboarding.
      // Existing profiles from before this marker was introduced are treated
      // as established accounts and migrated by RootNavigator. The
      // transaction prevents a concurrent ensure call from resetting a
      // completion marker written by another signed-in device.
      if (created) update.onboardingComplete = false;
      tx.set(ref, update, { merge: true });
    });
    logOperation('update', 'users', user.uid);
    if (created) {
      // Denominator for badge rarity stats ("unlocked by 12% of users"),
      // bumped once per genuinely new account, not every login.
      updateDoc(doc(db, 'meta', 'totalUsers'), { count: increment(1) })
        .catch(() => setDoc(doc(db, 'meta', 'totalUsers'), { count: 1 }, { merge: true }).catch(() => {}));
    }
    return { created };
  }

  export async function getUserProfile(userId) {
    if (!userId) return null;
    const snap = await getDoc(doc(db, 'users', userId));
    logOperation('read', 'users', userId);
    return snap.exists() ? { id: snap.id, ...snap.data() } : null;
  }

  // Collected once during onboarding's genre-picker step. Used to give a
  // brand-new account (no ratings yet, so nothing to compute "taste" from)
  // some real signal from minute one, currently just pre-checks matching
  // chips in Explore's filter, intentionally modest rather than standing
  // up a full recommendation engine on day one.
  export async function setPreferredGenres(userId, genres) {
    const ref = doc(db, 'users', userId);
    await setDoc(ref, { preferredGenres: genres }, { merge: true });
    logOperation('update', 'users', userId);
  }

  // Set once, from RootNavigator's finishOnboarding, the account-level
  // source of truth, independent of local storage or app reinstalls.
  export async function markOnboardingComplete(userId) {
    const ref = doc(db, 'users', userId);
    await setDoc(ref, { onboardingComplete: true }, { merge: true });
    logOperation('update', 'users', userId);
  }

  // Bio is a short free-text field on the user's profile doc, used by the
  // signup "complete your profile" flow and shown on Profile/PublicProfile.
  export async function updateUserBio(userId, bio) {
    const ref = doc(db, 'users', userId);
    await setDoc(ref, { bio: (bio || '').trim().slice(0, 200) }, { merge: true });
    logOperation('update', 'users', userId);
  }

  // Friends-only fanout target for the activity/notifications bell,
  // replaces the old "every user on the platform" behavior.
  export async function getFriendIdsFor(userId) {
    const snap = await getDocs(collection(db, 'users', userId, 'friends'));
    logOperation('read', 'users/friends');
    return snap.docs.map((d) => d.id);
  }

  // --- Friends ---
  // Friend requests live in a top-level collection, keyed deterministically
  // (fromUid_toUid) so a user can't send duplicate requests. Accepted
  // friendships are mirrored into both users' `friends` subcollections for
  // fast, symmetric lookups.
  export async function searchUsers(searchText, excludingUserId) {
    const trimmed = searchText.trim().toLowerCase();
    if (!trimmed) return [];
    const snap = await getDocs(collection(db, 'users'));
    logOperation('read', 'users');
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((u) => u.id !== excludingUserId && (u.name || '').toLowerCase().includes(trimmed));
  }

  // --- Usernames ---
  // Display name (`name` on the user doc) is what people SEE everywhere in
  // the app. Username is what people SEARCH to add someone as a friend,
  // shorter, unique, fixed format. Uniqueness is enforced with a second
  // top-level `usernames` collection: doc ID is the lowercase username,
  // its only field is the owner's uid. Claiming a username is a
  // transaction so two people can't grab the same one at once.
  const USERNAME_REGEX = /^[a-z0-9_]{3,20}$/;

  export function validateUsernameFormat(rawUsername) {
    const clean = (rawUsername || '').trim().toLowerCase();
    if (!USERNAME_REGEX.test(clean)) {
      return '3-20 characters: lowercase letters, numbers, and underscores only.';
    }
    return null;
  }

  export async function isUsernameAvailable(rawUsername, forUserId) {
    const clean = (rawUsername || '').trim().toLowerCase();
    if (validateUsernameFormat(clean)) return false;
    const snap = await getDoc(doc(db, 'usernames', clean));
    logOperation('read', 'usernames', clean);
    return !snap.exists() || snap.data().uid === forUserId;
  }

  // Claims `rawUsername` for `userId`, releasing whatever username they
  // held before (if any). Throws a friendly error if it's taken or badly
  // formatted.
  export async function setUsername(userId, rawUsername) {
    const clean = (rawUsername || '').trim().toLowerCase();
    const formatError = validateUsernameFormat(clean);
    if (formatError) throw new Error(formatError);

    const newRef = doc(db, 'usernames', clean);
    const userRef = doc(db, 'users', userId);

    await runTransaction(db, async (tx) => {
      const newSnap = await tx.get(newRef);
      if (newSnap.exists() && newSnap.data().uid !== userId) {
        throw new Error('That username is already taken.');
      }
      const userSnap = await tx.get(userRef);
      const previousUsername = userSnap.exists() ? userSnap.data().username : null;

      tx.set(newRef, { uid: userId });
      tx.set(userRef, { username: clean }, { merge: true });
      if (previousUsername && previousUsername !== clean) {
        tx.delete(doc(db, 'usernames', previousUsername));
      }
    });
    logOperation('write', 'usernames', clean);
  }

  // "Who invited you?", set once, right after signup, from a search-by-
  // username picker (see InvitePromptModal.js). Self-owned write (the
  // invitee sets it on their own doc), so no rules change needed. Guarded
  // so it can't be silently overwritten if called twice.
  export async function setReferredBy(userId, referrerUid) {
    if (!userId || !referrerUid || userId === referrerUid) return;
    const ref = doc(db, 'users', userId);
    const snap = await getDoc(ref);
    logOperation('read', 'users', userId);
    if (snap.exists() && snap.data().referredBy) return; // already set, don't clobber
    await setDoc(ref, { referredBy: referrerUid }, { merge: true });
    logOperation('write', 'users', userId);
  }

  // Used by "Add Friends", prefix search on the `usernames` collection
  // (its doc IDs ARE the lowercase usernames, so this is a plain indexed
  // range query, not a full scan). Returns full profiles so the UI can
  // still show each person's display name + photo, not just their handle.
  export async function searchUsersByUsername(rawPrefix, excludingUserId) {
    const clean = (rawPrefix || '').trim().toLowerCase();
    if (!clean) return [];
    const q = query(
      collection(db, 'usernames'),
      orderBy('__name__'),
      startAt(clean),
      endAt(clean + '\uf8ff'),
      limit(20)
    );
    const snap = await getDocs(q);
    logOperation('read', 'usernames');
    const uids = snap.docs.map((d) => d.data().uid).filter((uid) => uid && uid !== excludingUserId);
    if (uids.length === 0) return [];
    const usersById = await getUsersByIds(uids);
    return uids.map((uid) => usersById.get(uid)).filter(Boolean);
  }

  function friendRequestId(fromUid, toUid) {
    return `${fromUid}_${toUid}`;
  }

  // Returns 'friends' | 'outgoing' | 'incoming' | 'none'
  export async function getFriendshipStatus(userId, otherId) {
    const friendSnap = await getDoc(doc(db, 'users', userId, 'friends', otherId));
    logOperation('read', 'users/friends', otherId);
    if (friendSnap.exists()) return 'friends';

    const outSnap = await getDoc(doc(db, 'friendRequests', friendRequestId(userId, otherId)));
    logOperation('read', 'friendRequests');
    if (outSnap.exists() && outSnap.data().status === 'pending') return 'outgoing';

    const inSnap = await getDoc(doc(db, 'friendRequests', friendRequestId(otherId, userId)));
    logOperation('read', 'friendRequests');
    if (inSnap.exists() && inSnap.data().status === 'pending') return 'incoming';

    return 'none';
  }

  export async function sendFriendRequest({ fromUid, fromName, fromPhotoURL, toUid }) {
    const ref = doc(db, 'friendRequests', friendRequestId(fromUid, toUid));
    await setDoc(ref, {
      fromUid,
      fromName: fromName || 'Someone',
      fromPhotoURL: fromPhotoURL || null,
      toUid,
      status: 'pending',
      createdAt: serverTimestamp(),
    });
    logOperation('write', 'friendRequests', ref.id);
  }

  export async function getIncomingFriendRequests(userId) {
    const q = query(
      collection(db, 'friendRequests'),
      where('toUid', '==', userId),
      where('status', '==', 'pending')
    );
    const snap = await getDocs(q);
    logOperation('read', 'friendRequests');
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }

  export async function getOutgoingFriendRequests(userId) {
    const q = query(
      collection(db, 'friendRequests'),
      where('fromUid', '==', userId),
      where('status', '==', 'pending')
    );
    const snap = await getDocs(q);
    logOperation('read', 'friendRequests');
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }

  export async function respondToFriendRequest(requestId, accept) {
    const reqRef = doc(db, 'friendRequests', requestId);
    const reqSnap = await getDoc(reqRef);
    if (!reqSnap.exists()) return;
    const { fromUid, fromName, fromPhotoURL, toUid } = reqSnap.data();

    if (!accept) {
      await deleteDoc(reqRef);
      return;
    }

    const [fromProfile, toProfile] = await Promise.all([
      getDoc(doc(db, 'users', fromUid)),
      getDoc(doc(db, 'users', toUid)),
    ]);

    const batch = writeBatch(db);
    batch.set(doc(db, 'users', toUid, 'friends', fromUid), {
      name: fromProfile.exists() ? fromProfile.data().name : fromName,
      photoURL: fromProfile.exists() ? fromProfile.data().photoURL : fromPhotoURL,
      since: serverTimestamp(),
    });
    batch.set(doc(db, 'users', fromUid, 'friends', toUid), {
      name: toProfile.exists() ? toProfile.data().name : 'Someone',
      photoURL: toProfile.exists() ? toProfile.data().photoURL : null,
      since: serverTimestamp(),
    });
    // Denormalized counter on the public profile doc, lets any viewer's
    // profile screen show a friend count without reading the other
    // person's private `friends` subcollection (which their own rules
    // correctly block for non-owners).
    batch.update(doc(db, 'users', toUid), { friendCount: increment(1) });
    batch.update(doc(db, 'users', fromUid), { friendCount: increment(1) });
    batch.delete(reqRef);
    await batch.commit();
    invalidateFriendsCache(fromUid);
    invalidateFriendsCache(toUid);
    bumpMyRatingsVersion();
    logOperation('write', 'users/friends');
  }

  // Friend docs only ever store the name/photo as it was at the moment the
  // friendship was created, never touched again afterward. This overlays
  // each friend's CURRENT users/{uid}.name / .photoURL on top of that
  // snapshot (falling back to the snapshot if a lookup comes back empty),
  // one batched query for the whole list rather than per-row.
  async function overlayFreshProfiles(entries, uidOf = (e) => e.id) {
    const uids = entries.map(uidOf).filter(Boolean);
    if (uids.length === 0) return entries;
    const fresh = await getUsersByIds(uids).catch(() => new Map());
    return entries.map((entry) => {
      const live = fresh.get(uidOf(entry));
      if (!live) return entry;
      return { ...entry, name: live.name || entry.name, photoURL: live.photoURL ?? entry.photoURL };
    });
  }

  export async function getFriends(userId, { force = false } = {}) {
    const cached = friendsCache.get(userId);
    if (!force && cached && Date.now() - cached.ts < FRIENDS_CACHE_TTL_MS) {
      return cached.data;
    }
    const snap = await getDocs(collection(db, 'users', userId, 'friends'));
    logOperation('read', 'users/friends');
    const rawData = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const data = await overlayFreshProfiles(rawData);
    friendsCache.set(userId, { data, ts: Date.now() });
    return data;
  }

  // Batched user-doc lookup, fetches up to 30 users per query via `in`
  // instead of one getDoc() per user. Used anywhere we previously did
  // Promise.all(ids.map(getDoc)), which billed one read call per person
  // for the exact same information a single indexed query returns.
  export async function getUsersByIds(userIds) {
    const uniqueIds = [...new Set(userIds)].filter(Boolean);
    if (uniqueIds.length === 0) return new Map();
    const chunks = [];
    for (let i = 0; i < uniqueIds.length; i += 30) chunks.push(uniqueIds.slice(i, i + 30));
    const snaps = await Promise.all(
      chunks.map((chunk) => getDocs(query(collection(db, 'users'), where(documentId(), 'in', chunk))))
    );
    logOperation('read', 'users');
    const map = new Map();
    snaps.forEach((snap) => snap.docs.forEach((d) => map.set(d.id, { id: d.id, ...d.data() })));
    return map;
  }

  // Friend docs are a denormalized snapshot (name/photo at add-time), not
  // live, so online status needs its own fetch straight from each
  // person's own user doc. Used by the Friends list and People on Cinewood
  // to draw the green/offline dot.
  export async function getPresenceForUsers(userIds) {
    const usersById = await getUsersByIds(userIds);
    const results = [...new Set(userIds)].filter(Boolean).map((uid) => [uid, usersById.get(uid)?.presence ?? null]);
    return Object.fromEntries(results);
  }

  // "People on Cinewood", everyone with an account, most-active first.
  // Activity is `usageStats.totalMinutes`, tracked quietly in the
  // background (see presence.js) and never shown to anyone; it only
  // decides ordering here. Accounts the viewer isn't allowed to see (per
  // their `account` privacy setting) are left out entirely rather than
  // shown as a locked row, this list is for discovering new people, not
  // for browsing accounts you can't access.
  export async function getPeopleOnCinewood(viewerUid, { force = false } = {}) {
    // Only the expensive part (scanning the whole `users` collection) is
    // cached, privacy/friends filtering still runs fresh per viewer below,
    // reading just that viewer's own (small) friends subcollection.
    let allUsers;
    if (!force && peopleCache.data && Date.now() - peopleCache.ts < PEOPLE_CACHE_TTL_MS) {
      allUsers = peopleCache.data;
    } else {
      const snap = await getDocs(collection(db, 'users'));
      logOperation('read', 'users');
      allUsers = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      peopleCache = { data: allUsers, ts: Date.now() };
    }

    const friendsSnap = await getDocs(collection(db, 'users', viewerUid, 'friends'));
    logOperation('read', 'users/friends');
    const friendIds = new Set(friendsSnap.docs.map((d) => d.id));

    return allUsers
      .filter((u) => u.id !== viewerUid)
      .filter((u) => {
        const setting = (u.privacy && u.privacy.account) || 'everyone';
        if (setting === 'everyone') return true;
        if (setting === 'friends') return friendIds.has(u.id);
        return false; // 'private'
      })
      .sort((a, b) => (b.usageStats?.totalMinutes || 0) - (a.usageStats?.totalMinutes || 0));
  }

  // Denormalized friendCount can't be trusted to just increment/decrement
  // forever, a retried delete, a double-tap, or any other double-call
  // eventually drifts it negative (seen in production: an account's
  // friendCount went to -2 after two friends deleted their accounts).
  // removeFriend below now reads-then-clamps inside a transaction instead
  // of blindly incrementing, so it can never go below 0 no matter how many
  // times it's called.
  export async function removeFriend(userId, otherId) {
    await runTransaction(db, async (tx) => {
      // Reads before writes, Firestore transactions require this order.
      const userRef = doc(db, 'users', userId);
      const otherRef = doc(db, 'users', otherId);
      const [userSnap, otherSnap] = await Promise.all([tx.get(userRef), tx.get(otherRef)]);
      const userCount = userSnap.exists() ? (userSnap.data().friendCount || 0) : 0;
      const otherCount = otherSnap.exists() ? (otherSnap.data().friendCount || 0) : 0;

      tx.delete(doc(db, 'users', userId, 'friends', otherId));
      tx.delete(doc(db, 'users', otherId, 'friends', userId));
      tx.update(userRef, { friendCount: Math.max(0, userCount - 1) });
      tx.update(otherRef, { friendCount: Math.max(0, otherCount - 1) });
    });
    invalidateFriendsCache(userId);
    invalidateFriendsCache(otherId);
    bumpMyRatingsVersion();
    logOperation('delete', 'users/friends');
  }

  // Self-repair for the friendCount drift bug above, recomputes it from
  // the actual friends subcollection (which only the owner can read) and
  // corrects the stored number if it's ever wrong. Called once when a
  // person opens their own Profile tab; harmless no-op if already correct.
  const RECONCILE_INTERVAL_MS = 24 * 60 * 60 * 1000; // once/day is plenty for a rare drift bug
  const RECONCILE_KEY = (uid) => `friendcount_reconciled_${uid}`;

  export async function reconcileFriendCount(userId) {
    // Was running on every single Profile tab focus (2 reads + a
    // conditional write) to self-heal a rare drift bug, gated to once a
    // day per account instead.
    try {
      const lastRun = await AsyncStorage.getItem(RECONCILE_KEY(userId));
      if (lastRun && Date.now() - Number(lastRun) < RECONCILE_INTERVAL_MS) return;
    } catch {
      // if AsyncStorage itself fails, fall through and just run it
    }

    const [friendsSnap, userSnap] = await Promise.all([
      getDocs(collection(db, 'users', userId, 'friends')),
      getDoc(doc(db, 'users', userId)),
    ]);
    logOperation('read', 'users/friends');
    const actual = friendsSnap.size;
    const stored = userSnap.exists() ? (userSnap.data().friendCount || 0) : 0;
    if (actual !== stored) {
      await updateDoc(doc(db, 'users', userId), { friendCount: actual });
      logOperation('write', 'users', userId);
    }
    AsyncStorage.setItem(RECONCILE_KEY(userId), String(Date.now())).catch(() => {});
  }

  // --- Activity ---
  // "activity" stays a shared collection, it's the source of truth for
  // content-level features (Home's "Friends Rated Recently", "who rated this").
  // Each user's Notifications tab reads from their OWN inbox subcollection
  // instead, fanned out below, so it's genuinely personal, separate data.
  function buildActivityMessage({ type, userName, contentName, extra }) {
    const name = userName || 'Someone';
    switch (type) {
      case 'rated': {
        const stars = extra?.stars;
        // A show rated a few seasons at a time says which seasons, e.g.
        // "Saif rated S1, S2 of Peaky Blinders 7.5★".
        const what = extra?.seasonLabel
          ? `${extra.seasonLabel} of ${contentName || 'a title'}`
          : (contentName || 'a title');
        return stars
          ? `${name} rated ${what} ${stars}★`
          : `${name} rated ${what}`;
      }
      case 'added_content':
        return `${name} added ${contentName || 'a title'} to the library`;
      case 'friend_request':
        return `${name} sent you a friend request`;
      case 'friend_accept':
        return `${name} accepted your friend request`;
      default:
        return `${name} did something with ${contentName || 'a title'}`;
    }
  }

  const NOTIFIABLE_TYPES = new Set(['rated', 'friend_request', 'friend_accept']);

  export async function logActivity({ type, userId, userName, contentId, contentName, extra, visibility, visibilityUserIds }) {
    const activityData = {
      type,
      userId,
      userName,
      contentId,
      contentName,
      extra: extra || null,
      message: buildActivityMessage({ type, userName, contentName, extra }),
      createdAt: serverTimestamp(),
      // Kept on the activity doc so feeds built from it (Home's "Friends Rated
      // Recently") can apply the same visibility rules as the rating itself.
      ...(visibility && visibility !== 'everyone' ? { visibility, visibilityUserIds: visibilityUserIds || [] } : {}),
    };

    const activityRef = await addDoc(collection(db, 'activity'), activityData);
    logOperation('write', 'activity', activityRef.id);
    recentActivityCache = { data: null, ts: 0 };

    // Library adds are recorded above for stats/history, but they aren't
    // "someone did something with YOU", don't push them into anyone's
    // notification inbox.
    if (!NOTIFIABLE_TYPES.has(type)) return activityRef;

    // Friends only hear about a rating if they are allowed to see it (the
    // same rules as canViewRating). 'none' never gets this far from the rating
    // flows, but is covered here too.
    let otherUserIds = await getFriendIdsFor(userId);
    if (visibility === 'none') otherUserIds = [];
    else if (visibility === 'exceptList') {
      const hidden = new Set(visibilityUserIds || []);
      otherUserIds = otherUserIds.filter((id) => !hidden.has(id));
    } else if (visibility === 'onlyList') {
      const allowed = new Set(visibilityUserIds || []);
      otherUserIds = otherUserIds.filter((id) => allowed.has(id));
    }
    if (otherUserIds.length > 0) {
      const batch = writeBatch(db);
      otherUserIds.forEach((otherId) => {
        const inboxRef = doc(collection(db, 'users', otherId, 'inbox'));
        batch.set(inboxRef, { ...activityData, read: false });
      });
      await batch.commit();
      logOperation('write', 'users/inbox');

      const usersById = await getUsersByIds(otherUserIds);
      const tokens = otherUserIds.map((id) => usersById.get(id)?.pushToken).filter(Boolean);
      sendPushNotifications(tokens, {
        title: 'Cinewood',
        body: activityData.message,
        // contentId was missing here before, the push landed with no
        // way to know which title/list it was about, so tapping it had
        // nothing to deep-link to and fell back to wherever the app
        // happens to open (Home). Mirrors the field NotificationsScreen
        // already reads off the same activity doc for in-app taps.
        data: { type, contentId: contentId || null, chatId: null },
      }).catch((err) => captureException(err, { context: 'activity push notification', type }));
    }

    return activityRef;
  }

  // Clears the blue unread indicator on a user's notification inbox. Called
  // when the Notifications screen has shown the current unread state to the
  // user, not on every fetch, so the dot has a chance to actually be seen.
  export async function markInboxRead(userId) {
    const q = query(collection(db, 'users', userId, 'inbox'), where('read', '==', false));
    const snap = await getDocs(q);
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.update(d.ref, { read: true }));
    await batch.commit();
    logOperation('update', 'users/inbox');
  }

// Real-time: fires with the timestamp (ms) of the newest inbox item, or 0
  // if the inbox is empty. Used to light up the Home tab dot without the
  // user needing to open the Notifications screen first.
  export function listenToLatestActivityTimestamp(userId, callback) {
    const q = query(collection(db, 'users', userId, 'inbox'), orderBy('createdAt', 'desc'), limit(1));
    return onSnapshot(q, (snap) => {
      if (snap.empty) { callback(0); return; }
      const data = snap.docs[0].data();
      callback(data.createdAt?.toDate ? data.createdAt.toDate().getTime() : Date.now());
    }, (err) => {
      // Expected during sign-out/account-switch: the listener can briefly
      // outlive the auth session it was created for before its cleanup
      // runs, and Firestore reports that as permission-denied. Swallow it
      // instead of letting it surface as an uncaught error.
      if (err.code !== 'permission-denied') console.warn('Activity listener error:', err.message);
    });
  }

  // Real-time unread count for the bell badge on Home. This used to be a
  // one-time getActivityFeedForUser() fetch inside HomeScreen's load(),
  // re-run on focus, which raced against markInboxRead()'s write:
  // NotificationsScreen marks items read in its focus-effect *cleanup*
  // (when the user navigates back), an async batch write, and Home's own
  // focus effect re-fetches at roughly the same moment navigation
  // completes. The badge would read the pre-write state and stay stuck
  // at the old count until some later, unrelated refresh. A live listener
  // sidesteps the race entirely, the badge updates the instant the write
  // actually commits, whenever that is, instead of at a fixed point in
  // the navigation lifecycle that may run before it.
  export function listenToUnreadInboxCount(userId, callback) {
    const q = query(collection(db, 'users', userId, 'inbox'), where('read', '==', false));
    return onSnapshot(q, (snap) => {
      callback(snap.size);
    }, (err) => {
      // Expected during sign-out/account-switch (see listenToLatestActivityTimestamp).
      if (err.code !== 'permission-denied') console.warn('Unread inbox listener error:', err.message);
    });
  }

  // One-shot version, for services/digest.js, which just needs a count
  // at a point in time to decide whether there's anything worth a daily
  // summary notification, not a live subscription.
  export async function getUnreadInboxCount(userId) {
    const q = query(collection(db, 'users', userId, 'inbox'), where('read', '==', false));
    const snap = await getDocs(q);
    logOperation('read', 'users/inbox');
    return snap.size;
  }

  export async function getRecentActivity({ force = false } = {}) {
    if (!force && recentActivityCache.data && Date.now() - recentActivityCache.ts < ACTIVITY_CACHE_TTL_MS) {
      return recentActivityCache.data;
    }
    const q = query(collection(db, 'activity'), orderBy('createdAt', 'desc'), limit(RECENT_ACTIVITY_LIMIT));
    const snap = await getDocs(q);
    logOperation('read', 'activity');
    const data = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    recentActivityCache = { data, ts: Date.now() };
    return data;
  }

  // --- Personal per-user notification inbox ---
  export async function getActivityFeedForUser(userId) {
    const q = query(collection(db, 'users', userId, 'inbox'), orderBy('createdAt', 'desc'));
    const snap = await getDocs(q);
    logOperation('read', 'users/inbox');
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }

  // Real delete, this is the user's own private data, safe to wipe.
  export async function clearActivityFeed(userId) {
    const snap = await getDocs(collection(db, 'users', userId, 'inbox'));
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    logOperation('delete', 'users/inbox');
  }
  

// Recently rated content (deduped by title, most-recent-rating first), used
// for the Home screen's "Friends Rated Recently" row.
// windowDays: 7 | 30 | null (null = no limit, i.e. "max")
// Content rated by the caller's FRIENDS in the given window, this used to read
// the entire app's activity with no friend filter at all, so it was really
// "everyone rated recently" mislabeled as a friends feature. A userId is now
// required so we can scope it correctly.
export async function getRecentlyRatedContent(userId, windowDays = 7, limit = 30) {
  if (!userId) return [];
  const [activity, friendIds] = await Promise.all([getRecentActivity(), getFriendIdsFor(userId)]);
  if (friendIds.length === 0) return [];
  const friendSet = new Set(friendIds);

  // Only ratings this viewer is allowed to see (same rules as canViewRating).
  const rated = activity.filter((a) => a.type === 'rated' && a.createdAt?.toDate && friendSet.has(a.userId)
    && canViewRating({ userId: a.userId, visibility: a.visibility, visibilityUserIds: a.visibilityUserIds }, userId));

  const cutoff = windowDays != null ? Date.now() - windowDays * 86400000 : null;
  const inWindow = cutoff != null
    ? rated.filter((a) => a.createdAt.toDate().getTime() >= cutoff)
    : rated;

  const seen = new Set();
  const deduped = [];
  for (const a of inWindow) {
    if (seen.has(a.contentId)) continue;
    seen.add(a.contentId);
    deduped.push(a);
    if (deduped.length >= limit) break;
  }

  const withContent = await Promise.all(
    deduped.map(async (a) => {
      const content = await getContentById(a.contentId);
      if (!content) return null;
      return {
        ...content,
        lastRatedBy: a.userName,
        lastRatedById: a.userId,
        lastStars: a.extra?.stars ?? null,
        lastRatedAt: a.createdAt,
      };
    })
  );
  const results = withContent.filter(Boolean);

  // Rater photo, the activity log only ever stored userName, not a photo,
  // so the "Friends rated recently" row had no way to show a real avatar
  // and fell back to initials always, even though the same friend's photo
  // is right there on their own profile screen. Fetching per rated item
  // would mean a redundant read per item for what's usually the same
  // handful of friends, so this fetches each distinct rater once instead.
  const raterIds = [...new Set(results.map((r) => r.lastRatedById).filter(Boolean))];
  if (raterIds.length > 0) {
    const profiles = await Promise.all(raterIds.map((id) => getUserProfile(id)));
    const photoById = new Map(profiles.map((p, i) => [raterIds[i], p?.photoURL || null]));
    for (const r of results) r.lastRatedByPhoto = photoById.get(r.lastRatedById) || null;
  }

  return results;
}

// --- Comments on a review ---
export async function addComment(contentId, ratingId, { userId, userName, text }) {
  const ref = await addDoc(collection(db, 'content', contentId, 'ratings', ratingId, 'comments'), {
    userId,
    userName,
    text,
    likedBy: [],
    dislikedBy: [],
    createdAt: serverTimestamp(),
  });
  logOperation('write', 'content/ratings/comments', ref.id);
  return ref;
}

export async function getComments(contentId, ratingId) {
  const q = query(
    collection(db, 'content', contentId, 'ratings', ratingId, 'comments'),
    orderBy('createdAt', 'asc')
  );
  const snap = await getDocs(q);
  logOperation('read', 'content/ratings/comments');
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// Toggle like or dislike on a comment. Removes the opposite reaction if switching.
// `alreadyReacted` is the caller's own current like/dislike state for this
// user, CommentRow already has it (iLiked/iDisliked, derived from the
// comment doc it's already rendering), so passing it here skips a
// getDoc read that was otherwise just re-fetching what the caller already
// knew, before the actual toggle write could even start.
export async function toggleCommentReaction(contentId, ratingId, commentId, userId, type, alreadyReacted) {
  const ref = doc(db, 'content', contentId, 'ratings', ratingId, 'comments', commentId);
  let already = alreadyReacted;
  if (already === undefined) {
    const snap = await getDoc(ref);
    const data = snap.data() || {};
    already = type === 'like' ? (data.likedBy || []).includes(userId) : (data.dislikedBy || []).includes(userId);
  }

  if (type === 'like') {
    await updateDoc(ref, {
      likedBy: already ? arrayRemove(userId) : arrayUnion(userId),
      dislikedBy: arrayRemove(userId),
    });
  } else {
    await updateDoc(ref, {
      dislikedBy: already ? arrayRemove(userId) : arrayUnion(userId),
      likedBy: arrayRemove(userId),
    });
  }
  logOperation('update', 'content/ratings/comments', commentId);
}
export async function toggleReviewReaction(contentId, ratingId, userId, type, alreadyReacted) {
  const ref = doc(db, 'content', contentId, 'ratings', ratingId);
  let already = alreadyReacted;
  if (already === undefined) {
    const snap = await getDoc(ref);
    const data = snap.data() || {};
    already = type === 'like' ? (data.likedBy || []).includes(userId) : (data.dislikedBy || []).includes(userId);
  }

  if (type === 'like') {
    await updateDoc(ref, {
      likedBy: already ? arrayRemove(userId) : arrayUnion(userId),
      dislikedBy: arrayRemove(userId),
    });
  } else {
    await updateDoc(ref, {
      dislikedBy: already ? arrayRemove(userId) : arrayUnion(userId),
      likedBy: arrayRemove(userId),
    });
  }
  invalidateRatingsCache();
  invalidateRatingsForContent(contentId);
  logOperation('update', 'content/ratings', ratingId);
}

// --- Friends' reviews feed (Home screen) ---
// A "review" is just a rating with free-text attached (see `review` on
// addRating above). This pulls the most recently-written reviewed
// ratings from the given friends via a collectionGroup query across
// every content/{id}/ratings subcollection, resolves each one's content
// doc, and excludes whatever this user has already dismissed from their
// own feed with clearReviewFromFeed, dismissing only ever touches this
// user's own dismissedReviews subcollection, never the rating itself or
// anyone else's feed.
export async function getFriendsReviewsFeed(userId, friendIds, { maxResults = 20 } = {}) {
  if (!userId || !friendIds || friendIds.length === 0) return [];

  const dismissedSnap = await getDocs(collection(db, 'users', userId, 'dismissedReviews'));
  logOperation('read', 'users/dismissedReviews');
  const dismissed = new Set(dismissedSnap.docs.map((d) => d.id));

  // Firestore 'in' queries cap at 30 values, chunk so a friends list
  // bigger than that doesn't just silently drop everyone past #30.
  const uniqueFriendIds = [...new Set(friendIds)].filter(Boolean);
  const chunks = [];
  for (let i = 0; i < uniqueFriendIds.length; i += 30) chunks.push(uniqueFriendIds.slice(i, i + 30));

  const ratingDocs = [];
  for (const chunk of chunks) {
    const q = query(
      collectionGroup(db, 'ratings'),
      where('userId', 'in', chunk),
      orderBy('createdAt', 'desc'),
      limit(maxResults)
    );
    const snap = await getDocs(q);
    logOperation('read', 'ratings (collectionGroup, friends feed)');
    snap.docs.forEach((d) => ratingDocs.push(d));
  }

  const candidates = ratingDocs
    .map((d) => ({ id: d.id, contentId: d.ref.parent.parent.id, ...d.data() }))
    .filter((r) => r.review && !dismissed.has(r.id) && canViewRating(r, userId))
    .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0))
    .slice(0, maxResults);

  if (candidates.length === 0) return [];

  const contentIds = [...new Set(candidates.map((r) => r.contentId))];
  const contents = await Promise.all(contentIds.map((id) => getContentById(id)));
  const contentById = new Map(contentIds.map((id, i) => [id, contents[i]]));

  return candidates
    .filter((r) => contentById.get(r.contentId))
    .map((r) => ({ rating: r, content: contentById.get(r.contentId) }));
}

// Per-user dismissal, hides one review from MY feed only. Doesn't touch
// the rating doc itself, so it stays fully visible everywhere else
// (the title's own review list, the rater's own profile, etc.) and to
// every other friend who hasn't dismissed it.
export async function clearReviewFromFeed(userId, ratingId) {
  if (!userId || !ratingId) return;
  const ref = doc(db, 'users', userId, 'dismissedReviews', ratingId);
  await setDoc(ref, { at: serverTimestamp() });
  logOperation('write', 'users/dismissedReviews', ratingId);
}

// --- Watchlist (stored as users/{userId}/watchlist/{contentId}) ---
export async function addToWatchlist(userId, { contentId, contentName, thumbnailUrl }) {
  const ref = doc(db, 'users', userId, 'watchlist', contentId);
  const result = await setDoc(ref, { contentId, contentName, thumbnailUrl: thumbnailUrl || null, addedAt: serverTimestamp() });
  await updateDoc(doc(db, 'users', userId), { 'badgeStats.watchlistSize': increment(1) })
    .catch((err) => captureException(err, { context: 'watchlistSize increment (can drift the badge/stats counter)', userId }));
  bumpMyRatingsVersion();
  logOperation('write', 'users/watchlist', contentId);
  return result;
}

export async function removeFromWatchlist(userId, contentId) {
  const ref = doc(db, 'users', userId, 'watchlist', contentId);
  const result = await deleteDoc(ref);
  await updateDoc(doc(db, 'users', userId), { 'badgeStats.watchlistSize': increment(-1) })
    .catch((err) => captureException(err, { context: 'watchlistSize decrement (can drift the badge/stats counter)', userId }));
  bumpMyRatingsVersion();
  logOperation('delete', 'users/watchlist', contentId);
  return result;
}

export async function getWatchlist(userId) {
  const q = query(collection(db, 'users', userId, 'watchlist'), orderBy('addedAt', 'desc'));
  const snap = await getDocs(q);
  logOperation('read', 'users/watchlist');
  return snap.docs.map((d) => ({ ...d.data() }));
}

export async function isInWatchlist(userId, contentId) {
  const ref = doc(db, 'users', userId, 'watchlist', contentId);
  const snap = await getDoc(ref);
  logOperation('read', 'users/watchlist', contentId);
  return snap.exists();
}


// --- Complaint / Suggestion board (public, in Profile → Settings) ---
// Suggestions can be marked "done", only by the admin account below,
// enforced here client-side (pair with a matching Firestore rule server-side).
export const FEEDBACK_ADMIN_EMAIL = 'businesswithuas155@gmail.com';

export async function addFeedback({ type, text, userId, userName }) {
  const ref = await addDoc(collection(db, 'feedback'), {
    type, // 'complaint' | 'suggestion'
    text,
    userId,
    userName,
    done: false,
    edited: false,
    createdAt: serverTimestamp(),
  });
  logOperation('write', 'feedback', ref.id);
  return ref;
}

export async function editFeedback(id, updates) {
  const result = await updateDoc(doc(db, 'feedback', id), { ...updates, edited: true });
  logOperation('update', 'feedback', id);
  return result;
}

export async function deleteFeedback(id) {
  const result = await deleteDoc(doc(db, 'feedback', id));
  logOperation('delete', 'feedback', id);
  return result;
}

export async function setFeedbackDone(id, done) {
  const result = await updateDoc(doc(db, 'feedback', id), { done });
  logOperation('update', 'feedback', id);
  return result;
}

export async function getAllFeedback() {
  const q = query(collection(db, 'feedback'), orderBy('createdAt', 'desc'));
  const snap = await getDocs(q);
  logOperation('read', 'feedback');
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// --- Chats / DMs ---
// chats/{chatId}                       -> { type, memberIds, members, groupName?, lastMessage, createdAt, updatedAt, lastRead }
// chats/{chatId}/messages/{messageId}  -> { type, text, senderId, senderName, senderPhotoURL, createdAt, contentCard?, reactions? }
//
// Direct chats use a deterministic id (sorted uids) so two people can never
// end up with two separate DM threads. Group chats get an auto id.
function directChatId(uidA, uidB) {
  return [uidA, uidB].sort().join('_');
}

export async function createOrGetDirectChat(currentUser, otherUser) {
  // currentUser / otherUser: { uid, name, photoURL }
  const chatId = directChatId(currentUser.uid, otherUser.uid);
  const ref = doc(db, 'chats', chatId);
  const snap = await getDoc(ref);
  logOperation('read', 'chats', chatId);
  if (snap.exists()) {
    // `members` is a denormalized snapshot taken when the chat was first
    // created, it was never refreshed after that, so a profile photo (or
    // name) changed later stayed stale in every existing chat forever,
    // even though the same friend's current photo shows correctly on
    // their own profile screen (which reads the live doc, not this
    // snapshot). Both call sites here already have fresh name/photo at
    // the moment they open a chat, so re-syncing on open is a cheap,
    // self-healing fix, no backfill/migration needed for existing chats.
    const existing = snap.data();
    const freshMembers = {
      ...existing.members,
      [currentUser.uid]: { name: currentUser.name || 'You', photoURL: currentUser.photoURL || null },
      [otherUser.uid]: { name: otherUser.name || 'Someone', photoURL: otherUser.photoURL || null },
    };
    const changed = JSON.stringify(freshMembers) !== JSON.stringify(existing.members);
    if (changed) {
      await updateDoc(ref, { members: freshMembers });
      logOperation('update', 'chats', chatId);
    }
    return { id: snap.id, ...existing, members: freshMembers };
  }

  const chatData = {
    type: 'direct',
    memberIds: [currentUser.uid, otherUser.uid],
    members: {
      [currentUser.uid]: { name: currentUser.name || 'You', photoURL: currentUser.photoURL || null },
      [otherUser.uid]: { name: otherUser.name || 'Someone', photoURL: otherUser.photoURL || null },
    },
    lastMessage: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    lastRead: {},
  };
  await setDoc(ref, chatData);
  logOperation('write', 'chats', chatId);
  return { id: chatId, ...chatData };
}

// memberUsers: array of { uid, name, photoURL } INCLUDING the creator
export async function createGroupChat({ createdBy, memberUsers, groupName }) {
  const members = {};
  memberUsers.forEach((u) => {
    members[u.uid] = { name: u.name || 'Someone', photoURL: u.photoURL || null };
  });
  const chatData = {
    type: 'group',
    memberIds: memberUsers.map((u) => u.uid),
    members,
    groupName: groupName?.trim() || 'New group',
    createdBy,
    lastMessage: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    lastRead: {},
  };
  const ref = await addDoc(collection(db, 'chats'), chatData);
  logOperation('write', 'chats', ref.id);
  return { id: ref.id, ...chatData };
}

export async function getChatById(chatId) {
  const snap = await getDoc(doc(db, 'chats', chatId));
  logOperation('read', 'chats', chatId);
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

// One-shot (non-realtime) list of every chat the user is a member of,
// used by account deletion, which needs a plain array rather than a
// subscription.
export async function getUserChatsOnce(userId) {
  const q = query(collection(db, 'chats'), where('memberIds', 'array-contains', userId));
  const snap = await getDocs(q);
  logOperation('read', 'chats');
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// Live version of getChatById, used for things that must update in
// real time without a new message arriving, like the typing indicator or a
// group being renamed. Returns an unsubscribe function.
export function listenToChat(chatId, callback) {
  return onSnapshot(doc(db, 'chats', chatId), (snap) => {
    callback(snap.exists() ? { id: snap.id, ...snap.data() } : null);
  }, (err) => {
    if (err.code !== 'permission-denied') console.warn('Chat listener error:', err.message);
  });
}

// Typing presence, stores a timestamp per user under chats/{chatId}.typing.
// Readers treat anything older than a few seconds as "not typing anymore"
// instead of requiring a perfectly-timed clear write, so a dropped
// connection or a killed app doesn't leave a stale "is typing…" stuck on.
export async function setTyping(chatId, userId, isTyping) {
  return setDoc(
    doc(db, 'chats', chatId),
    { typing: { [userId]: isTyping ? serverTimestamp() : null } },
    { merge: true }
  );
}

// Real-time list of every chat the user is a member of, newest activity
// first, excluding chats this user has deleted from their own list (see
// clearChatForUser). Filtered client-side rather than in the query itself:
// Firestore can't combine an array-contains on memberIds with an inequality
// on a map field, and the list is small enough per-user that this costs
// nothing extra. Returns an unsubscribe function, call it on screen unmount.
export function listenToUserChats(userId, callback, onError) {
  const q = query(
    collection(db, 'chats'),
    where('memberIds', 'array-contains', userId),
    orderBy('updatedAt', 'desc')
  );
  return onSnapshot(q, (snap) => {
    const list = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((c) => !c.hiddenFor?.[userId]);
    callback(list);
  }, (err) => {
    // Expected during sign-out/account-switch (see listenToLatestActivityTimestamp).
    if (err.code !== 'permission-denied') console.warn('Chats listener error:', err.message);
    onError?.(err);
  });
}

// Chats-screen search, friends only (not all app users), each annotated
// with their existing direct chat id (if any) so tapping a result jumps
// into the existing conversation instead of creating a duplicate. Reuses
// getFriends (already cached) and getUserChatsOnce instead of a new
// Firestore query. `searchText` empty/blank returns every friend, this is
// meant to be called once when the search UI opens (so someone with a
// short friends list sees everyone immediately) and filtered client-side
// as they type, not re-queried per keystroke.
export async function getFriendsForChatSearch(userId) {
  const [friends, chats] = await Promise.all([getFriends(userId), getUserChatsOnce(userId)]);
  const chatByFriendId = new Map();
  chats.forEach((c) => {
    if (c.type !== 'direct') return;
    const otherId = (c.memberIds || []).find((id) => id !== userId);
    if (otherId) chatByFriendId.set(otherId, c);
  });
  return friends
    .map((f) => ({
      uid: f.id,
      name: f.name,
      photoURL: f.photoURL || null,
      chatId: chatByFriendId.get(f.id)?.id || null,
    }))
    .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
}

// --- Reply-to / disappearing-messages shared helpers ------------------------
// Every message-send function below calls these with the chat doc's data
// (read once, then reused for the lastMessage/notify update too, no extra
// read cost) so reply-to and disappearing-messages behave identically across
// every message type instead of each one reimplementing the same logic.

// Disappearing messages are ON by default (7 days) even for chats that have
// never touched the setting, missing/undefined `disappearingMessages` is
// treated as enabled, not disabled.
function buildExpiresAt(chatData) {
  const setting = chatData?.disappearingMessages;
  const enabled = setting?.enabled !== false;
  if (!enabled) return null;
  const days = setting?.durationDays || 7;
  return Timestamp.fromMillis(Date.now() + days * 24 * 60 * 60 * 1000);
}

// A hidden (deleted-for-me) chat should come back to life the moment new
// activity happens for whoever isn't the sender, every message-send
// function below merges this into its existing lastMessage/updatedAt update
// instead of doing a second write. Only clears the list-visibility flag,
// never `deletedFor`, old messages stay hidden for that user even once the
// chat reappears (see clearChatForUser). Returns plain dot-path fields, e.g.
// { 'hiddenFor.uid2': false }.
function unhideForRecipients(chatData, senderId) {
  const fields = {};
  (chatData?.memberIds || []).forEach((id) => {
    if (id !== senderId && chatData?.hiddenFor?.[id]) {
      fields[`hiddenFor.${id}`] = false;
    }
  });
  return fields;
}

// A short, human-readable line shown in the quoted-reply strip when this
// message type is the one being replied to.
export function replyPreviewFor(m) {
  if (!m) return 'a message';
  if (m.type === 'text') return (m.text || '').slice(0, 120);
  if (m.type === 'content_card') return `🎬 ${m.contentCard?.name || 'a title'}`;
  if (m.type === 'gif') return '🖼️ GIF';
  if (m.type === 'poll') return `📊 ${m.question || 'Poll'}`;
  if (m.type === 'wrapped') return `🎬 ${m.wrapped?.label || 'Wrapped'}`;
  if (m.type === 'game_invite') return '🎮 Minigame';
  if (m.type === 'cfinder_share') return '🔗 Shared result';
  return 'a message';
}

// `replyTo` (the caller's arg) is the full original message object from
// local state, only a lightweight snapshot of it is ever persisted.
function buildReplyToField(replyTo) {
  if (!replyTo) return null;
  return {
    messageId: replyTo.id,
    type: replyTo.type,
    senderName: replyTo.senderName || 'Someone',
    preview: replyPreviewFor(replyTo),
  };
}

// Toggles disappearing messages for a chat. Stored on the chat doc so both
// members see the same state; missing this field entirely still means ON
// (see buildExpiresAt) so older chats don't need a migration.
export async function setDisappearingMessages(chatId, enabled, durationDays = 7) {
  await updateDoc(doc(db, 'chats', chatId), {
    disappearingMessages: { enabled, durationDays, updatedAt: serverTimestamp() },
  });
  logOperation('update', 'chats', chatId);
}

// Real-time message stream for one chat, oldest first.
export function listenToMessages(chatId, callback) {
  const q = query(collection(db, 'chats', chatId, 'messages'), orderBy('createdAt', 'asc'));
  return onSnapshot(q, (snap) => {
    callback(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
  }, (err) => {
    if (err.code !== 'permission-denied') console.warn('Messages listener error:', err.message);
  });
}

export async function sendMessage(chatId, { senderId, senderName, senderPhotoURL, text, replyTo }) {
  const trimmed = (text || '').trim();
  if (!trimmed) return;

  const chatRef = doc(db, 'chats', chatId);
  const chatSnap = await getDoc(chatRef);
  logOperation('read', 'chats', chatId);
  const chatData = chatSnap.data() || {};
  const expiresAt = buildExpiresAt(chatData);
  const replyToField = buildReplyToField(replyTo);

  await addDoc(collection(db, 'chats', chatId, 'messages'), {
    type: 'text',
    text: trimmed,
    senderId,
    senderName: senderName || 'Someone',
    senderPhotoURL: senderPhotoURL || null,
    createdAt: serverTimestamp(),
    reactions: {},
    ...(expiresAt ? { expiresAt } : {}),
    ...(replyToField ? { replyTo: replyToField } : {}),
  });
  logOperation('write', 'chats/messages');

  await updateDoc(chatRef, {
    lastMessage: { text: trimmed, senderId, senderName: senderName || 'Someone', createdAt: serverTimestamp() },
    updatedAt: serverTimestamp(),
    [`lastRead.${senderId}`]: serverTimestamp(),
    ...unhideForRecipients(chatData, senderId),
  });
  logOperation('update', 'chats', chatId);

  await notifyChatMembers(chatId, chatData, senderId, senderName, trimmed.slice(0, 80));
}

// Shared by every message-sending function. Notifies everyone else in the
// chat (the other person in a 1:1, or every other member in a group) EXCEPT
// anyone whose `activeChatId` currently equals this chat, i.e. someone who
// already has the conversation open right now doesn't need a push.
// Exported so services/cfinder.js's shareCfinderResult can reuse it instead
// of duplicating the "who gets notified" logic for a second message type.
export async function notifyChatMembers(chatId, chatData, senderId, senderName, preview) {
  const otherIds = (chatData.memberIds || []).filter((id) => id !== senderId);
  if (otherIds.length === 0) return;

  const usersById = await getUsersByIds(otherIds);
  const toNotify = otherIds.filter((id) => usersById.get(id)?.activeChatId !== chatId);
  if (toNotify.length === 0) return;

  const batch = writeBatch(db);
  toNotify.forEach((otherId) => {
    const inboxRef = doc(collection(db, 'users', otherId, 'inbox'));
    batch.set(inboxRef, {
      type: 'message',
      userId: senderId,
      userName: senderName || 'Someone',
      contentId: chatId,
      contentName: chatData.type === 'group' ? (chatData.groupName || 'Group chat') : (senderName || 'Someone'),
      extra: { preview, chatType: chatData.type || 'direct' },
      createdAt: serverTimestamp(),
    });
  });
  await batch.commit();
  if (toNotify.length > 0) logOperation('write', 'users/inbox');

  const tokens = toNotify
    .map((id) => usersById.get(id)?.pushToken)
    .filter(Boolean);
  const chatTitle = chatData.type === 'group' ? (chatData.groupName || 'Group chat') : (senderName || 'Someone');
  sendPushNotifications(tokens, {
    title: chatTitle,
    body: chatData.type === 'group' ? `${senderName || 'Someone'}: ${preview}` : preview,
    data: { type: 'message', chatId },
  }).catch((err) => captureException(err, { context: 'chat message push notification', chatId }));
}

// Drops a movie/show into the chat as a card. `card` is the small snapshot
// shown in the bubble, the full record still lives in content/{contentId}.
export async function sendContentCardMessage(chatId, { senderId, senderName, senderPhotoURL, card, replyTo }) {
  const chatRef = doc(db, 'chats', chatId);
  const chatSnap = await getDoc(chatRef);
  logOperation('read', 'chats', chatId);
  const chatData = chatSnap.data() || {};
  const expiresAt = buildExpiresAt(chatData);
  const replyToField = buildReplyToField(replyTo);

  await addDoc(collection(db, 'chats', chatId, 'messages'), {
    type: 'content_card',
    senderId,
    senderName: senderName || 'Someone',
    senderPhotoURL: senderPhotoURL || null,
    createdAt: serverTimestamp(),
    contentCard: card,
    reactions: {},
    ...(expiresAt ? { expiresAt } : {}),
    ...(replyToField ? { replyTo: replyToField } : {}),
  });
  logOperation('write', 'chats/messages');

  const preview = `📎 ${card.name}`;

  await updateDoc(chatRef, {
    lastMessage: { text: preview, senderId, senderName: senderName || 'Someone', createdAt: serverTimestamp() },
    updatedAt: serverTimestamp(),
    [`lastRead.${senderId}`]: serverTimestamp(),
    ...unhideForRecipients(chatData, senderId),
  });
  logOperation('update', 'chats', chatId);

  await notifyChatMembers(chatId, chatData, senderId, senderName, preview);
}

// Drops a Wrapped into the chat as an interactive card. `wrapped` is a
// COMPACT snapshot/reference, not the full stat set, just enough for the
// bubble preview (title count, hours) and for WrappedChatCard to know
// whose Wrapped to open and for which period. The recipient always gets
// the real numbers by opening it, which recomputes live from the OWNER's
// ratings via computeWrapped(ownerId, ...), this message never carries
// (and never needs to carry) the owner's full rating history.
export async function sendWrappedMessage(chatId, { senderId, senderName, senderPhotoURL, wrapped, replyTo }) {
  const chatRef = doc(db, 'chats', chatId);
  const chatSnap = await getDoc(chatRef);
  logOperation('read', 'chats', chatId);
  const chatData = chatSnap.data() || {};
  const expiresAt = buildExpiresAt(chatData);
  const replyToField = buildReplyToField(replyTo);

  await addDoc(collection(db, 'chats', chatId, 'messages'), {
    type: 'wrapped',
    senderId,
    senderName: senderName || 'Someone',
    senderPhotoURL: senderPhotoURL || null,
    createdAt: serverTimestamp(),
    wrapped, // { ownerId, ownerName, period, refDate, label, totalRatings, hoursWatched }
    reactions: {},
    ...(expiresAt ? { expiresAt } : {}),
    ...(replyToField ? { replyTo: replyToField } : {}),
  });
  logOperation('write', 'chats/messages');

  const preview = `🎬 ${wrapped.ownerName}'s ${wrapped.label} Wrapped`;

  await updateDoc(chatRef, {
    lastMessage: { text: preview, senderId, senderName: senderName || 'Someone', createdAt: serverTimestamp() },
    updatedAt: serverTimestamp(),
    [`lastRead.${senderId}`]: serverTimestamp(),
    ...unhideForRecipients(chatData, senderId),
  });
  logOperation('update', 'chats', chatId);

  await notifyChatMembers(chatId, chatData, senderId, senderName, preview);
}

// Drops a reference to a Duel into the chat as a tappable card. `duelCard`
// is a compact snapshot (duelId, contentName, posterUrl, nameA/nameB,
// status at share-time), same spirit as sendWrappedMessage just above:
// tapping it always opens the real, live DuelDetailScreen via duelId, this
// is just enough to render the preview bubble.
export async function sendDuelCardMessage(chatId, { senderId, senderName, senderPhotoURL, duelCard, replyTo }) {
  const chatRef = doc(db, 'chats', chatId);
  const chatSnap = await getDoc(chatRef);
  logOperation('read', 'chats', chatId);
  const chatData = chatSnap.data() || {};
  const expiresAt = buildExpiresAt(chatData);
  const replyToField = buildReplyToField(replyTo);

  await addDoc(collection(db, 'chats', chatId, 'messages'), {
    type: 'duel_card',
    senderId,
    senderName: senderName || 'Someone',
    senderPhotoURL: senderPhotoURL || null,
    createdAt: serverTimestamp(),
    duelCard,
    reactions: {},
    ...(expiresAt ? { expiresAt } : {}),
    ...(replyToField ? { replyTo: replyToField } : {}),
  });
  logOperation('write', 'chats/messages');

  const preview = `🥊 Duel: ${duelCard.contentName}`;

  await updateDoc(chatRef, {
    lastMessage: { text: preview, senderId, senderName: senderName || 'Someone', createdAt: serverTimestamp() },
    updatedAt: serverTimestamp(),
    [`lastRead.${senderId}`]: serverTimestamp(),
    ...unhideForRecipients(chatData, senderId),
  });
  logOperation('update', 'chats', chatId);

  await notifyChatMembers(chatId, chatData, senderId, senderName, preview);
}

// A small "Alex rated Oppenheimer ★9" line dropped into the message stream,
// posted automatically after someone rates a title from inside a chat.
// `actorId`, when given, is whoever's action produced this system message
// (e.g. the person who just rated a shared title), NOT a sender in the
// normal chat sense (the message itself stays unattributed/centered), but
// stamped onto lastMessage/lastRead exactly like a real message so THEY
// don't see their own action come back as an unread orange dot with their
// own name attached, the way a senderId-less system message otherwise would
// for every member including the person who triggered it.
// --- Polls -------------------------------------------------------------
// Sends a poll as a normal message doc. `options` is an array of plain
// strings; each gets a short stable id so votes can key off it without
// relying on option text (which the sender could theoretically send
// duplicated). `votes` is a flat { userId: optionId } map, one entry per
// voter, which is what makes "one vote per user" trivial to enforce.
export async function sendPollMessage(chatId, { senderId, senderName, senderPhotoURL, question, options, replyTo }) {
  const trimmedQuestion = (question || '').trim();
  const cleanOptions = (options || []).map((o) => (o || '').trim()).filter(Boolean);
  if (!trimmedQuestion || cleanOptions.length < 2) {
    throw new Error('A poll needs a question and at least 2 options');
  }

  const chatRef = doc(db, 'chats', chatId);
  const chatSnap = await getDoc(chatRef);
  logOperation('read', 'chats', chatId);
  const chatData = chatSnap.data() || {};
  const expiresAt = buildExpiresAt(chatData);
  const replyToField = buildReplyToField(replyTo);

  const pollOptions = cleanOptions.map((text, i) => ({ id: String(i), text }));

  await addDoc(collection(db, 'chats', chatId, 'messages'), {
    type: 'poll',
    question: trimmedQuestion,
    options: pollOptions,
    votes: {},
    senderId,
    senderName: senderName || 'Someone',
    senderPhotoURL: senderPhotoURL || null,
    createdAt: serverTimestamp(),
    reactions: {},
    ...(expiresAt ? { expiresAt } : {}),
    ...(replyToField ? { replyTo: replyToField } : {}),
  });
  logOperation('write', 'chats/messages');

  const preview = `📊 ${trimmedQuestion}`;
  await updateDoc(chatRef, {
    lastMessage: { text: preview, senderId, senderName: senderName || 'Someone', createdAt: serverTimestamp() },
    updatedAt: serverTimestamp(),
    [`lastRead.${senderId}`]: serverTimestamp(),
    ...unhideForRecipients(chatData, senderId),
  });
  logOperation('update', 'chats', chatId);

  await notifyChatMembers(chatId, chatData, senderId, senderName, preview);
}

// Casts (or changes) a vote. Tapping the option the user already picked
// clears their vote instead of re-recording it, everything else stays a
// straight overwrite of their one entry in the votes map, which is what
// keeps this "one vote per user" without needing a transaction to dedupe.
export async function voteOnPoll(chatId, messageId, userId, optionId) {
  const ref = doc(db, 'chats', chatId, 'messages', messageId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const votes = { ...(snap.data().votes || {}) };
    if (votes[userId] === optionId) {
      delete votes[userId];
    } else {
      votes[userId] = optionId;
    }
    tx.update(ref, { votes });
  });
  logOperation('update', 'chats/messages', messageId);
}

// --- Delete / unsend ----------------------------------------------------
// "Unsend for everyone", a real delete, same as clearChat's per-message
// delete. Only meaningful for the sender's own messages; enforced in the UI
// (the security rule already allows any member to delete a message doc, the
// same way it already does for clearChat).
export async function deleteMessagesForEveryone(chatId, messageIds) {
  if (!messageIds?.length) return;
  const batch = writeBatch(db);
  messageIds.forEach((id) => batch.delete(doc(db, 'chats', chatId, 'messages', id)));
  await batch.commit();
  logOperation('delete', 'chats/messages');
}

// "Delete for me", hides the message only for this user by adding them to
// deletedFor; the other member's copy is untouched. Cheap: one field update
// per message, no fan-out.
export async function deleteMessagesForMe(chatId, messageIds, userId) {
  if (!messageIds?.length) return;
  const batch = writeBatch(db);
  messageIds.forEach((id) => batch.update(doc(db, 'chats', chatId, 'messages', id), { deletedFor: arrayUnion(userId) }));
  await batch.commit();
  logOperation('update', 'chats/messages');
}

// --- Segmented / paginated message loading -------------------------------
// Loads only the newest `pageSize` messages in real time, instead of the
// whole chat history, this is what ChatScreen uses now instead of
// listenToMessages. Returns both the plain data (oldest-first, for
// rendering) and the raw QueryDocumentSnapshots (needed as a startAfter
// cursor for loadOlderMessages below).
export function listenToRecentMessages(chatId, pageSize, callback) {
  const q = query(
    collection(db, 'chats', chatId, 'messages'),
    orderBy('createdAt', 'desc'),
    limit(pageSize)
  );
  return onSnapshot(q, (snap) => {
    const docs = [...snap.docs].reverse();
    callback(docs.map((d) => ({ id: d.id, ...d.data() })), docs);
  }, (err) => {
    if (err.code !== 'permission-denied') console.warn('Messages listener error:', err.message);
  });
}

// One-shot (non-realtime) fetch of the next-older page, starting right
// before `beforeDoc` (a QueryDocumentSnapshot, the oldest one currently
// loaded). Deliberately NOT a listener: older pages don't need to be live,
// so this avoids leaving N growing onSnapshot subscriptions open as someone
// scrolls back through history.
export async function loadOlderMessages(chatId, beforeDoc, pageSize) {
  if (!beforeDoc) return { messages: [], docs: [], hasMore: false };
  const q = query(
    collection(db, 'chats', chatId, 'messages'),
    orderBy('createdAt', 'desc'),
    startAfter(beforeDoc),
    limit(pageSize)
  );
  const snap = await getDocs(q);
  logOperation('read', 'chats/messages');
  const docs = [...snap.docs].reverse();
  return { messages: docs.map((d) => ({ id: d.id, ...d.data() })), docs, hasMore: snap.docs.length === pageSize };
}

export async function postSystemMessage(chatId, text, actorId) {
  const chatSnap = await getDoc(doc(db, 'chats', chatId));
  logOperation('read', 'chats', chatId);
  const expiresAt = buildExpiresAt(chatSnap.data() || {});

  await addDoc(collection(db, 'chats', chatId, 'messages'), {
    type: 'system',
    text,
    createdAt: serverTimestamp(),
    ...(expiresAt ? { expiresAt } : {}),
  });
  logOperation('write', 'chats/messages');
  await updateDoc(doc(db, 'chats', chatId), {
    lastMessage: { text, senderId: actorId || null, senderName: null, createdAt: serverTimestamp() },
    updatedAt: serverTimestamp(),
    ...(actorId ? { [`lastRead.${actorId}`]: serverTimestamp() } : {}),
  });
  logOperation('update', 'chats', chatId);
}

// Tapping an emoji under a content card toggles it, one reaction per user
// per message; tapping the same emoji again clears it.
export async function toggleMessageReaction(chatId, messageId, userId, emoji) {
  const ref = doc(db, 'chats', chatId, 'messages', messageId);
  const snap = await getDoc(ref);
  logOperation('read', 'chats/messages', messageId);
  if (!snap.exists()) return;
  const reactions = { ...(snap.data().reactions || {}) };
  if (reactions[userId] === emoji) {
    delete reactions[userId];
  } else {
    reactions[userId] = emoji;
  }
  await updateDoc(ref, { reactions });
  logOperation('update', 'chats/messages', messageId);
}

// ----------------------------------------------------------------------------
// Higher or Lower, a 5-round minigame played inside a 1:1 chat. One game
// lives at chats/{chatId}/games/{gameId}; a small `game_invite` message in
// the normal messages subcollection just points at it (mirrors how
// content_card messages point at a full content/{contentId} doc).
//
// Design choices, since both players are rarely online at once:
//  - All 5 rounds' title pairs are chosen ONCE, up front, when the invite is
//    created (one read of `content` + one collection-group read per player
//    to bias toward mutually-rated titles, +TMDb trending only if the app's
//    library can't fill 10 slots). Rounds don't re-roll later, so nothing
//    needs to "wait" for a second network call mid-game.
//  - Rounds play out sequentially. `currentRoundIndex` + `activatedAt` mark
//    the one live round; guessing on it is a single transaction that also
//    reveals + scores + advances the round IF the transaction sees the other
//    player has already guessed. Whoever submits second is the one whose
//    write does the revealing, no cloud function needed.
//  - If a round sits unrevealed past HL_ROUND_TIMEOUT_MS (one player never
//    opens the chat), resolveExpiredHigherLowerRound() reveals it using
//    whatever guesses exist (possibly zero) and moves the game on. This is
//    called lazily by the game card whenever a client has it open and
//    notices the deadline passed, same "client resolves staleness it
//    happens to observe" pattern the typing indicator already uses.
// ----------------------------------------------------------------------------

export const HL_TOTAL_ROUNDS = 5;
export const HL_ROUND_TIMEOUT_MS = 24 * 60 * 60 * 1000; // 24h, covers players on different schedules

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function toRoundTitle(item, source) {
  return {
    contentId: item.id || null,
    tmdbId: item.tmdbId || null,
    name: item.name,
    thumbnailUrl: item.thumbnailUrl || item.posterUrl || null,
    year: item.year || null,
    tmdbRating: item.tmdbRating,
    source, // 'content' (from the app's shared library) | 'tmdb' (fallback)
  };
}

// Picks up to HL_TOTAL_ROUNDS*2 distinct titles for a new game between two
// players, mutually-rated titles shuffled to the front of the pool so they
// come up more often without being the only option. Falls back to TMDb
// trending if the shared library doesn't have enough rated titles yet.
async function pickHigherLowerRounds(uidA, uidB) {
  const allContent = await getAllContent();
  const rated = allContent.filter((c) => typeof c.tmdbRating === 'number');

  const [ratingsA, ratingsB] = await Promise.all([
    getUserRatings(uidA, { allContent }),
    getUserRatings(uidB, { allContent }),
  ]);
  const ratedByA = new Set(ratingsA.map((r) => r.content.id));
  const ratedByB = new Set(ratingsB.map((r) => r.content.id));
  const mutual = rated.filter((c) => ratedByA.has(c.id) && ratedByB.has(c.id));
  const mutualIds = new Set(mutual.map((c) => c.id));
  const rest = rated.filter((c) => !mutualIds.has(c.id));

  let pool = [...shuffle(mutual), ...shuffle(rest)].map((c) => toRoundTitle(c, 'content'));

  const NEEDED = HL_TOTAL_ROUNDS * 2;
  if (pool.length < NEEDED) {
    try {
      const trending = await getTrending();
      const seenTmdbIds = new Set(pool.map((t) => t.tmdbId).filter(Boolean));
      const extra = shuffle(
        trending.filter((t) => typeof t.tmdbRating === 'number' && !seenTmdbIds.has(t.tmdbId))
      ).map((t) => toRoundTitle(t, 'tmdb'));
      pool = [...pool, ...extra];
    } catch (_) {
      // No network / TMDb hiccup, just proceeds with whatever the library had.
    }
  }
  pool = pool.slice(0, NEEDED);

  const rounds = {};
  for (let i = 0; i * 2 + 1 < pool.length && i < HL_TOTAL_ROUNDS; i++) {
    rounds[String(i)] = {
      titleA: pool[i * 2],
      titleB: pool[i * 2 + 1],
      guesses: {},
      guessedAt: {},
      revealed: false,
      revealedAt: null,
      correctUids: [],
    };
  }
  return rounds;
}

// A tie (equal TMDb rating) counts as correct for anyone who guessed either
// way, rare, and calling it "wrong" for both players would feel like a bug
// rather than a real edge case.
function hlRoundCorrectUids(round, guesses) {
  const a = round.titleA?.tmdbRating;
  const b = round.titleB?.tmdbRating;
  const actual = b > a ? 'higher' : b < a ? 'lower' : 'tie';
  return Object.entries(guesses)
    .filter(([, guess]) => actual === 'tie' || guess === actual)
    .map(([uid]) => uid);
}

// Creates the game doc + drops the invite card into the chat in one batch.
// Throws if the app doesn't have enough rated titles (+TMDb fallback) to
// build at least a couple of rounds.
export async function sendGameInviteMessage(chatId, {
  senderId, senderName, senderPhotoURL, otherUserId, otherUserName, otherUserPhoto, replyTo,
}) {
  const rounds = await pickHigherLowerRounds(senderId, otherUserId);
  const roundCount = Object.keys(rounds).length;
  if (roundCount < 2) {
    throw new Error("Not enough rated titles yet to start Higher or Lower");
  }

  const chatRefForRead = doc(db, 'chats', chatId);
  const preReadChatSnap = await getDoc(chatRefForRead);
  logOperation('read', 'chats', chatId);
  const preReadChatData = preReadChatSnap.data() || {};
  const expiresAt = buildExpiresAt(preReadChatData);
  const replyToField = buildReplyToField(replyTo);

  const gameRef = doc(collection(db, 'chats', chatId, 'games'));
  const messageRef = doc(collection(db, 'chats', chatId, 'messages'));
  const preview = `🎬 ${senderName || 'Someone'} started a Higher or Lower game`;

  const batch = writeBatch(db);
  batch.set(gameRef, {
    type: 'higher_lower',
    status: 'pending', // pending -> active (accepted) | declined
    createdBy: senderId,
    players: [senderId, otherUserId],
    playerNames: { [senderId]: senderName || 'Someone', [otherUserId]: otherUserName || 'Someone' },
    playerPhotos: { [senderId]: senderPhotoURL || null, [otherUserId]: otherUserPhoto || null },
    totalRounds: roundCount,
    currentRoundIndex: 0,
    scores: { [senderId]: 0, [otherUserId]: 0 },
    rounds,
    messageId: messageRef.id,
    activatedAt: null,
    respondedAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(messageRef, {
    type: 'game_invite',
    gameId: gameRef.id,
    gameType: 'higher_lower',
    senderId,
    senderName: senderName || 'Someone',
    senderPhotoURL: senderPhotoURL || null,
    createdAt: serverTimestamp(),
    reactions: {},
    ...(expiresAt ? { expiresAt } : {}),
    ...(replyToField ? { replyTo: replyToField } : {}),
  });
  const chatRef = chatRefForRead;
  batch.update(chatRef, {
    lastMessage: { text: preview, senderId, senderName: senderName || 'Someone', createdAt: serverTimestamp() },
    updatedAt: serverTimestamp(),
    [`lastRead.${senderId}`]: serverTimestamp(),
    ...unhideForRecipients(preReadChatData, senderId),
  });
  await batch.commit();
  logOperation('write', 'chats/games', gameRef.id);
  logOperation('write', 'chats/messages', messageRef.id);
  logOperation('update', 'chats', chatId);

  await notifyChatMembers(chatId, preReadChatData, senderId, senderName, preview);

  return gameRef.id;
}

// Live game state, the invite card / game card both subscribe to this
// rather than re-fetching, since it changes on every guess either player makes.
export function listenToGame(chatId, gameId, callback) {
  return onSnapshot(doc(db, 'chats', chatId, 'games', gameId), (snap) => {
    callback(snap.exists() ? { id: snap.id, ...snap.data() } : null);
  }, (err) => {
    if (err.code !== 'permission-denied') console.warn('Game listener error:', err.message);
  });
}

export async function respondToGameInvite(chatId, gameId, accept) {
  const ref = doc(db, 'chats', chatId, 'games', gameId);
  await updateDoc(ref, accept ? {
    status: 'active',
    activatedAt: serverTimestamp(),
    respondedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  } : {
    status: 'declined',
    respondedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  logOperation('update', 'chats/games', gameId);
}

// Submits one player's guess for the current round. A single transaction:
// records the guess, and if the other player had already guessed, also
// reveals the round, scores it, and advances (or completes) the game right
// there, whichever guess lands second is what triggers the reveal, so it
// works fine with the two players never being online at the same time.
export async function submitHigherLowerGuess(chatId, gameId, userId, guess) {
  const ref = doc(db, 'chats', chatId, 'games', gameId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const game = snap.data();
    if (game.status !== 'active') return;

    const idx = game.currentRoundIndex;
    const key = String(idx);
    const round = game.rounds?.[key];
    if (!round || round.revealed || round.guesses?.[userId]) return; // no-op: stale round or duplicate tap

    const updates = {
      [`rounds.${key}.guesses.${userId}`]: guess,
      [`rounds.${key}.guessedAt.${userId}`]: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const otherUid = (game.players || []).find((id) => id !== userId);
    const bothGuesses = { ...(round.guesses || {}), [userId]: guess };
    if (otherUid && bothGuesses[otherUid]) {
      const correctUids = hlRoundCorrectUids(round, bothGuesses);
      correctUids.forEach((uid) => { updates[`scores.${uid}`] = increment(1); });
      updates[`rounds.${key}.revealed`] = true;
      updates[`rounds.${key}.revealedAt`] = serverTimestamp();
      updates[`rounds.${key}.correctUids`] = correctUids;

      if (idx >= game.totalRounds - 1) {
        updates.status = 'completed';
        updates.completedAt = serverTimestamp();
      } else {
        updates.currentRoundIndex = idx + 1;
        updates.activatedAt = serverTimestamp();
      }
    }

    tx.update(ref, updates);
  });
  logOperation('update', 'chats/games', gameId);
}

// Called opportunistically by the game card when it notices the live round
// has sat unrevealed past HL_ROUND_TIMEOUT_MS, resolves it with whatever
// guesses exist (possibly none) instead of leaving the game stuck forever
// on a partner who never comes back. Safe to call speculatively: it's a
// no-op transaction if the round isn't actually expired.
export async function resolveExpiredHigherLowerRound(chatId, gameId) {
  const ref = doc(db, 'chats', chatId, 'games', gameId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const game = snap.data();
    if (game.status !== 'active') return;

    const idx = game.currentRoundIndex;
    const key = String(idx);
    const round = game.rounds?.[key];
    if (!round || round.revealed) return;

    const activatedMs = game.activatedAt?.toDate ? game.activatedAt.toDate().getTime() : 0;
    if (!activatedMs || Date.now() - activatedMs < HL_ROUND_TIMEOUT_MS) return;

    const guesses = round.guesses || {};
    const correctUids = hlRoundCorrectUids(round, guesses);
    const updates = {
      [`rounds.${key}.revealed`]: true,
      [`rounds.${key}.revealedAt`]: serverTimestamp(),
      [`rounds.${key}.correctUids`]: correctUids,
      [`rounds.${key}.expired`]: true,
      updatedAt: serverTimestamp(),
    };
    correctUids.forEach((uid) => { updates[`scores.${uid}`] = increment(1); });

    if (idx >= game.totalRounds - 1) {
      updates.status = 'completed';
      updates.completedAt = serverTimestamp();
    } else {
      updates.currentRoundIndex = idx + 1;
      updates.activatedAt = serverTimestamp();
    }

    tx.update(ref, updates);
  });
  logOperation('update', 'chats/games', gameId);
}

// ----------------------------------------------------------------------------
// Guess the Poster, a 5-round minigame played inside a 1:1 chat. Same shape
// as Higher or Lower above: one game doc at chats/{chatId}/games/{gameId},
// a `game_invite` message (gameType: 'guess_poster') pointing at it, rounds
// chosen once up front, and "whoever guesses second resolves the round"
// via a single transaction, no cloud function needed.
//
// Each round shows one heavily-cropped poster and 4 multiple-choice title
// options (1 correct + 3 distractors); BOTH players guess independently
// each round (not a "picker" + "guesser" split) so nobody needs a special
// hosting step and the app can auto-pick every round the same way Higher or
// Lower does. The crop itself is picked once at round-creation time
// (cropX/cropY fractions, 0..1) and stored on the round, not recomputed
// client-side, so both players' cards show the identical crop.
// ----------------------------------------------------------------------------

export const GTP_TOTAL_ROUNDS = 5;
export const GTP_OPTION_COUNT = 4;
export const GTP_ROUND_TIMEOUT_MS = HL_ROUND_TIMEOUT_MS; // same 24h grace window

// Keeps the crop window comfortably inside the poster on every side,
// without this a round could occasionally roll a crop that's mostly the
// poster's blank border/edge and give the game away for free (or away from
// anything recognizable at all).
const GTP_CROP_MIN = 0.08;
const GTP_CROP_MAX = 0.72;

function toGtpTitle(item, source) {
  const contentId = item.id || null;
  const tmdbId = item.tmdbId || null;
  return {
    key: `${source}:${contentId || tmdbId}`,
    contentId,
    tmdbId,
    name: item.name,
    posterUrl: item.thumbnailUrl || item.posterUrl || null,
    year: item.year || null,
    source, // 'content' (shared library) | 'tmdb' (fallback)
  };
}

// Picks up to GTP_TOTAL_ROUNDS distinct "answer" titles (mutually-rated
// titles biased to the front, same as Higher or Lower's pool), each paired
// with 3 distractors drawn from the rest of the pool. Falls back to TMDb
// trending if the shared library doesn't have at least 4 posters to work with.
async function pickGuessPosterRounds(uidA, uidB) {
  const allContent = await getAllContent();
  const withPoster = allContent.filter((c) => c.thumbnailUrl || c.posterUrl);

  const [ratingsA, ratingsB] = await Promise.all([
    getUserRatings(uidA, { allContent }),
    getUserRatings(uidB, { allContent }),
  ]);
  const ratedByA = new Set(ratingsA.map((r) => r.content.id));
  const ratedByB = new Set(ratingsB.map((r) => r.content.id));
  const mutual = withPoster.filter((c) => ratedByA.has(c.id) && ratedByB.has(c.id));
  const mutualIds = new Set(mutual.map((c) => c.id));
  const rest = withPoster.filter((c) => !mutualIds.has(c.id));

  let pool = [...shuffle(mutual), ...shuffle(rest)].map((c) => toGtpTitle(c, 'content'));

  if (pool.length < 4) {
    try {
      const trending = await getTrending();
      const seenKeys = new Set(pool.map((t) => t.key));
      const extra = shuffle(
        trending.filter((t) => t.posterUrl && !seenKeys.has(`tmdb:${t.tmdbId}`))
      ).map((t) => toGtpTitle(t, 'tmdb'));
      pool = [...pool, ...extra];
    } catch (_) {
      // No network / TMDb hiccup, proceeds with whatever the library had.
    }
  }
  if (pool.length < 4) return {};

  const roundCount = Math.min(GTP_TOTAL_ROUNDS, pool.length);
  const rounds = {};
  for (let i = 0; i < roundCount; i++) {
    const answer = pool[i];
    const distractorPool = shuffle(pool.filter((t) => t.key !== answer.key));
    const distractors = distractorPool.slice(0, GTP_OPTION_COUNT - 1);
    if (distractors.length < GTP_OPTION_COUNT - 1) break; // not enough titles left for a full option set
    const options = shuffle([answer, ...distractors]);
    rounds[String(i)] = {
      answerKey: answer.key,
      answer,
      options,
      cropX: GTP_CROP_MIN + Math.random() * (GTP_CROP_MAX - GTP_CROP_MIN),
      cropY: GTP_CROP_MIN + Math.random() * (GTP_CROP_MAX - GTP_CROP_MIN),
      guesses: {},
      guessedAt: {},
      revealed: false,
      revealedAt: null,
      correctUids: [],
    };
  }
  return rounds;
}

function gtpRoundCorrectUids(round, guesses) {
  return Object.entries(guesses)
    .filter(([, guessKey]) => guessKey === round.answerKey)
    .map(([uid]) => uid);
}

// Creates the game doc + drops the invite card into the chat in one batch.
export async function sendGuessPosterInviteMessage(chatId, {
  senderId, senderName, senderPhotoURL, otherUserId, otherUserName, otherUserPhoto, replyTo,
}) {
  const rounds = await pickGuessPosterRounds(senderId, otherUserId);
  const roundCount = Object.keys(rounds).length;
  if (roundCount < 2) {
    throw new Error("Not enough posters to start Guess the Poster yet");
  }

  const chatRefForRead = doc(db, 'chats', chatId);
  const preReadChatSnap = await getDoc(chatRefForRead);
  logOperation('read', 'chats', chatId);
  const preReadChatData = preReadChatSnap.data() || {};
  const expiresAt = buildExpiresAt(preReadChatData);
  const replyToField = buildReplyToField(replyTo);

  const gameRef = doc(collection(db, 'chats', chatId, 'games'));
  const messageRef = doc(collection(db, 'chats', chatId, 'messages'));
  const preview = `🖼️ ${senderName || 'Someone'} started a Guess the Poster game`;

  const batch = writeBatch(db);
  batch.set(gameRef, {
    type: 'guess_poster',
    status: 'pending', // pending -> active (accepted) | declined
    createdBy: senderId,
    players: [senderId, otherUserId],
    playerNames: { [senderId]: senderName || 'Someone', [otherUserId]: otherUserName || 'Someone' },
    playerPhotos: { [senderId]: senderPhotoURL || null, [otherUserId]: otherUserPhoto || null },
    totalRounds: roundCount,
    currentRoundIndex: 0,
    scores: { [senderId]: 0, [otherUserId]: 0 },
    rounds,
    messageId: messageRef.id,
    activatedAt: null,
    respondedAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(messageRef, {
    type: 'game_invite',
    gameId: gameRef.id,
    gameType: 'guess_poster',
    senderId,
    senderName: senderName || 'Someone',
    senderPhotoURL: senderPhotoURL || null,
    createdAt: serverTimestamp(),
    reactions: {},
    ...(expiresAt ? { expiresAt } : {}),
    ...(replyToField ? { replyTo: replyToField } : {}),
  });
  const chatRef = chatRefForRead;
  batch.update(chatRef, {
    lastMessage: { text: preview, senderId, senderName: senderName || 'Someone', createdAt: serverTimestamp() },
    updatedAt: serverTimestamp(),
    [`lastRead.${senderId}`]: serverTimestamp(),
    ...unhideForRecipients(preReadChatData, senderId),
  });
  await batch.commit();
  logOperation('write', 'chats/games', gameRef.id);
  logOperation('write', 'chats/messages', messageRef.id);
  logOperation('update', 'chats', chatId);

  await notifyChatMembers(chatId, preReadChatData, senderId, senderName, preview);

  return gameRef.id;
}

// Submits one player's multiple-choice guess (the option's `key`) for the
// current round. Same "second guess resolves the round" transaction shape
// as Higher or Lower's submitHigherLowerGuess.
export async function submitGuessPosterGuess(chatId, gameId, userId, guessKey) {
  const ref = doc(db, 'chats', chatId, 'games', gameId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const game = snap.data();
    if (game.status !== 'active') return;

    const idx = game.currentRoundIndex;
    const key = String(idx);
    const round = game.rounds?.[key];
    if (!round || round.revealed || round.guesses?.[userId]) return; // no-op: stale round or duplicate tap

    const updates = {
      [`rounds.${key}.guesses.${userId}`]: guessKey,
      [`rounds.${key}.guessedAt.${userId}`]: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const otherUid = (game.players || []).find((id) => id !== userId);
    const bothGuesses = { ...(round.guesses || {}), [userId]: guessKey };
    if (otherUid && bothGuesses[otherUid]) {
      const correctUids = gtpRoundCorrectUids(round, bothGuesses);
      correctUids.forEach((uid) => { updates[`scores.${uid}`] = increment(1); });
      updates[`rounds.${key}.revealed`] = true;
      updates[`rounds.${key}.revealedAt`] = serverTimestamp();
      updates[`rounds.${key}.correctUids`] = correctUids;

      if (idx >= game.totalRounds - 1) {
        updates.status = 'completed';
        updates.completedAt = serverTimestamp();
      } else {
        updates.currentRoundIndex = idx + 1;
        updates.activatedAt = serverTimestamp();
      }
    }

    tx.update(ref, updates);
  });
  logOperation('update', 'chats/games', gameId);
}

// Lazily nudges a stuck Guess the Poster round along, same pattern as
// resolveExpiredHigherLowerRound.
export async function resolveExpiredGuessPosterRound(chatId, gameId) {
  const ref = doc(db, 'chats', chatId, 'games', gameId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const game = snap.data();
    if (game.status !== 'active') return;

    const idx = game.currentRoundIndex;
    const key = String(idx);
    const round = game.rounds?.[key];
    if (!round || round.revealed) return;

    const activatedMs = game.activatedAt?.toDate ? game.activatedAt.toDate().getTime() : 0;
    if (!activatedMs || Date.now() - activatedMs < GTP_ROUND_TIMEOUT_MS) return;

    const guesses = round.guesses || {};
    const correctUids = gtpRoundCorrectUids(round, guesses);
    const updates = {
      [`rounds.${key}.revealed`]: true,
      [`rounds.${key}.revealedAt`]: serverTimestamp(),
      [`rounds.${key}.correctUids`]: correctUids,
      [`rounds.${key}.expired`]: true,
      updatedAt: serverTimestamp(),
    };
    correctUids.forEach((uid) => { updates[`scores.${uid}`] = increment(1); });

    if (idx >= game.totalRounds - 1) {
      updates.status = 'completed';
      updates.completedAt = serverTimestamp();
    } else {
      updates.currentRoundIndex = idx + 1;
      updates.activatedAt = serverTimestamp();
    }

    tx.update(ref, updates);
  });
  logOperation('update', 'chats/games', gameId);
}

// ----------------------------------------------------------------------------
// Would You Rather, the simplest of the minigames: no scoring winner, no
// right/wrong answer, just "did you two pick the same one?". Still uses one
// game doc (chats/{chatId}/games/{gameId}) with a small rounds map, same
// shape as the other two, but with no expiry/timeout handling, there's no
// pressure or asymmetric state to get stuck on, so it isn't needed.
//
// Title pairs default to the two players' SHARED watchlist (titles on both
// people's watchlists, the most "would either of us actually rewatch this"
// pairing), falling back to the union of both watchlists, then to TMDb
// trending if neither watchlist has enough titles yet.
// ----------------------------------------------------------------------------

export const WYR_TOTAL_ROUNDS = 5;

function toWyrTitle(item, source) {
  if (source === 'watchlist') {
    return {
      contentId: item.contentId || null,
      tmdbId: null,
      name: item.contentName,
      posterUrl: item.thumbnailUrl || null,
      source,
    };
  }
  return {
    contentId: null,
    tmdbId: item.tmdbId || null,
    name: item.name,
    posterUrl: item.posterUrl || item.thumbnailUrl || null,
    source, // 'tmdb'
  };
}

// Picks up to WYR_TOTAL_ROUNDS pairs (2 titles per round, no repeats within
// a game), shared-watchlist titles shuffled to the front, then the rest of
// either person's watchlist, then TMDb trending as a last resort.
async function pickWouldYouRatherRounds(uidA, uidB) {
  const [listA, listB] = await Promise.all([getWatchlist(uidA), getWatchlist(uidB)]);
  const idsB = new Set(listB.map((w) => w.contentId));
  const shared = listA.filter((w) => idsB.has(w.contentId));
  const sharedIds = new Set(shared.map((w) => w.contentId));
  const unionRest = [...listA, ...listB].filter((w) => !sharedIds.has(w.contentId));
  // De-dupe the union half (both lists can contain the same title, or
  // either list can contain duplicates by content across pages).
  const seenUnion = new Set();
  const dedupedRest = unionRest.filter((w) => {
    if (seenUnion.has(w.contentId)) return false;
    seenUnion.add(w.contentId);
    return true;
  });

  let pool = [...shuffle(shared), ...shuffle(dedupedRest)].map((w) => toWyrTitle(w, 'watchlist'));

  const NEEDED = WYR_TOTAL_ROUNDS * 2;
  if (pool.length < NEEDED) {
    try {
      const trending = await getTrending();
      const extra = shuffle(trending).map((t) => toWyrTitle(t, 'tmdb'));
      pool = [...pool, ...extra];
    } catch (_) {
      // No network / TMDb hiccup, proceeds with whatever the watchlists had.
    }
  }
  pool = pool.slice(0, NEEDED);

  const rounds = {};
  for (let i = 0; i * 2 + 1 < pool.length && i < WYR_TOTAL_ROUNDS; i++) {
    rounds[String(i)] = {
      titleA: pool[i * 2],
      titleB: pool[i * 2 + 1],
      picks: {}, // uid -> 'A' | 'B'
      pickedAt: {},
      revealed: false,
      revealedAt: null,
      matched: false,
    };
  }
  return rounds;
}

// Creates the game doc + drops the invite card into the chat in one batch.
export async function sendWouldYouRatherInviteMessage(chatId, {
  senderId, senderName, senderPhotoURL, otherUserId, otherUserName, otherUserPhoto, replyTo,
}) {
  const rounds = await pickWouldYouRatherRounds(senderId, otherUserId);
  const roundCount = Object.keys(rounds).length;
  if (roundCount < 2) {
    throw new Error("Add a few more titles to your watchlists to play Would You Rather");
  }

  const chatRefForRead = doc(db, 'chats', chatId);
  const preReadChatSnap = await getDoc(chatRefForRead);
  logOperation('read', 'chats', chatId);
  const preReadChatData = preReadChatSnap.data() || {};
  const expiresAt = buildExpiresAt(preReadChatData);
  const replyToField = buildReplyToField(replyTo);

  const gameRef = doc(collection(db, 'chats', chatId, 'games'));
  const messageRef = doc(collection(db, 'chats', chatId, 'messages'));
  const preview = `🤔 ${senderName || 'Someone'} started a Would You Rather game`;

  const batch = writeBatch(db);
  batch.set(gameRef, {
    type: 'would_you_rather',
    status: 'pending', // pending -> active (accepted) | declined
    createdBy: senderId,
    players: [senderId, otherUserId],
    playerNames: { [senderId]: senderName || 'Someone', [otherUserId]: otherUserName || 'Someone' },
    playerPhotos: { [senderId]: senderPhotoURL || null, [otherUserId]: otherUserPhoto || null },
    totalRounds: roundCount,
    currentRoundIndex: 0,
    matches: 0,
    rounds,
    messageId: messageRef.id,
    activatedAt: null,
    respondedAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(messageRef, {
    type: 'game_invite',
    gameId: gameRef.id,
    gameType: 'would_you_rather',
    senderId,
    senderName: senderName || 'Someone',
    senderPhotoURL: senderPhotoURL || null,
    createdAt: serverTimestamp(),
    reactions: {},
    ...(expiresAt ? { expiresAt } : {}),
    ...(replyToField ? { replyTo: replyToField } : {}),
  });
  const chatRef = chatRefForRead;
  batch.update(chatRef, {
    lastMessage: { text: preview, senderId, senderName: senderName || 'Someone', createdAt: serverTimestamp() },
    updatedAt: serverTimestamp(),
    [`lastRead.${senderId}`]: serverTimestamp(),
    ...unhideForRecipients(preReadChatData, senderId),
  });
  await batch.commit();
  logOperation('write', 'chats/games', gameRef.id);
  logOperation('write', 'chats/messages', messageRef.id);
  logOperation('update', 'chats', chatId);

  await notifyChatMembers(chatId, preReadChatData, senderId, senderName, preview);

  return gameRef.id;
}

// Submits one player's pick ('A' or 'B') for the current round. Whoever
// picks second resolves the round in the same transaction, records whether
// it was a match, bumps the shared `matches` counter, and advances.
export async function submitWouldYouRatherPick(chatId, gameId, userId, pick) {
  const ref = doc(db, 'chats', chatId, 'games', gameId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const game = snap.data();
    if (game.status !== 'active') return;

    const idx = game.currentRoundIndex;
    const key = String(idx);
    const round = game.rounds?.[key];
    if (!round || round.revealed || round.picks?.[userId]) return; // no-op: stale round or duplicate tap

    const updates = {
      [`rounds.${key}.picks.${userId}`]: pick,
      [`rounds.${key}.pickedAt.${userId}`]: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const otherUid = (game.players || []).find((id) => id !== userId);
    const bothPicks = { ...(round.picks || {}), [userId]: pick };
    if (otherUid && bothPicks[otherUid]) {
      const matched = bothPicks[userId] === bothPicks[otherUid];
      updates[`rounds.${key}.revealed`] = true;
      updates[`rounds.${key}.revealedAt`] = serverTimestamp();
      updates[`rounds.${key}.matched`] = matched;
      if (matched) updates.matches = increment(1);

      if (idx >= game.totalRounds - 1) {
        updates.status = 'completed';
        updates.completedAt = serverTimestamp();
      } else {
        updates.currentRoundIndex = idx + 1;
        updates.activatedAt = serverTimestamp();
      }
    }

    tx.update(ref, updates);
  });
  logOperation('update', 'chats/games', gameId);
}

// Presence: which chat (if any) a user currently has open. Powers the
// "don't notify someone who's already looking at this conversation" rule
// in notifyChatMembers above. Call with null when leaving a chat screen.
// NOT logged to the usage dashboard, this fires on nearly every chat
// screen focus/blur and would dominate the log for no real insight.
export async function setActiveChat(userId, chatId) {
  return setDoc(doc(db, 'users', userId), { activeChatId: chatId || null }, { merge: true });
}

// Marks everything in a chat as read for this user, clears their unread badge.
export async function markChatAsRead(chatId, userId) {
  const ref = doc(db, 'chats', chatId);
  const result = await updateDoc(ref, { [`lastRead.${userId}`]: serverTimestamp() });
  logOperation('update', 'chats', chatId);
  return result;
}

// Deletes every message document in the chat (real deletion, not a hide-flag)
// and resets the preview shown on the chats list.
export async function clearChat(chatId) {
  const snap = await getDocs(collection(db, 'chats', chatId, 'messages'));
  if (!snap.empty) {
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    logOperation('delete', 'chats/messages');
  }
  await updateDoc(doc(db, 'chats', chatId), { lastMessage: null });
  logOperation('update', 'chats', chatId);
}

// "Delete conversation" (per-user), WhatsApp's "Delete chat", not "Delete
// for everyone" (clearChat above is that one). Clears the chat history from
// just this user's side and removes it from just their own Chats list; the
// other member's copy of every message, and the chat itself, are untouched.
//
// Reuses the same per-message `deletedFor` field as deleteMessagesForMe,
// marking every existing message with this user's id means ChatScreen's
// existing "!(m.deletedFor||[]).includes(uid)" filter hides all of them with
// no new message-filtering logic needed, and it's a permanent per-message
// mark rather than a single cutoff timestamp, so it can't be undone by
// reopening the chat. `hiddenFor` is a separate, purely cosmetic flag for
// Chats-list visibility (see listenToUserChats), reopening via search
// (unhideChatForUser) or new activity (unhideForRecipients, wired into every
// send function) only ever clears that flag, never `deletedFor`, so a
// reopened conversation always starts empty for this user.
export async function clearChatForUser(chatId, userId) {
  const snap = await getDocs(collection(db, 'chats', chatId, 'messages'));
  logOperation('read', 'chats/messages');
  if (!snap.empty) {
    // Firestore batches cap at 500 writes, chunk defensively, even though a
    // friend-to-friend chat is very unlikely to ever hit that.
    const docs = snap.docs;
    for (let i = 0; i < docs.length; i += 450) {
      const batch = writeBatch(db);
      docs.slice(i, i + 450).forEach((d) => batch.update(d.ref, { deletedFor: arrayUnion(userId) }));
      await batch.commit();
    }
    logOperation('update', 'chats/messages');
  }
  await updateDoc(doc(db, 'chats', chatId), {
    [`hiddenFor.${userId}`]: true,
    // Per-user clear marker, `lastMessage` on the chat doc is shared by
    // both participants (it's what the list preview reads), so it can't
    // just be wiped here without also blanking the *other* person's
    // preview, who hasn't cleared anything. This timestamp lets the list
    // screen show "no messages" for whichever user cleared, while the
    // other participant's view is completely untouched, same shape as
    // hiddenFor above, just for the preview text instead of visibility.
    [`clearedAt.${userId}`]: serverTimestamp(),
  });
  logOperation('update', 'chats', chatId);
}

// Un-hides a chat this user had previously deleted, without restoring any
// old messages, called when they reopen it via Chats search
// (see getFriendsForChatSearch / ChatsListScreen).
export async function unhideChatForUser(chatId, userId) {
  await updateDoc(doc(db, 'chats', chatId), { [`hiddenFor.${userId}`]: false });
  logOperation('update', 'chats', chatId);
}

export async function leaveGroupChat(chatId, userId) {
  const ref = doc(db, 'chats', chatId);
  const snap = await getDoc(ref);
  logOperation('read', 'chats', chatId);
  if (!snap.exists()) return;
  const data = snap.data();
  const members = { ...(data.members || {}) };
  delete members[userId];
  await updateDoc(ref, {
    memberIds: arrayRemove(userId),
    members,
  });
  logOperation('update', 'chats', chatId);
}

// --- Full account deletion -------------------------------------------------
// Deletes (or, for shared threads, cleanly detaches from) every Firestore
// document this user owns. Reuses the existing per-feature delete helpers
// above wherever possible so this stays consistent with how each feature
// already cleans up after itself. `onProgress(label)` is called before each
// stage so the UI can show what's currently happening.
//
// Direct (1:1) chats are deleted outright, a DM with a deleted account is
// meaningless to keep. Group chats keep their message history for the
// remaining members (like leaving a group chat normally) rather than
// deleting messages other people can still see, since those are shared
// documents, not solely owned by this user.
export async function deleteAllUserData(userId, onProgress) {
  const notify = (label) => { try { onProgress?.(label); } catch (e) { /* no-op */ } };

  notify('Removing your ratings and watchlist…');
  await clearUserLibrary(userId);

  notify('Removing your friends…');
  const friends = await getFriends(userId);
  await Promise.all(friends.map((f) => removeFriend(userId, f.id)));

  notify('Clearing friend requests…');
  const [incoming, outgoing] = await Promise.all([
    getIncomingFriendRequests(userId),
    getOutgoingFriendRequests(userId),
  ]);
  await Promise.all(
    [...incoming, ...outgoing].map((r) => deleteDoc(doc(db, 'friendRequests', r.id)))
  );
  if (incoming.length + outgoing.length > 0) logOperation('delete', 'friendRequests');

  notify('Removing your chats…');
  const chats = await getUserChatsOnce(userId);
  await Promise.all(chats.map(async (chat) => {
    if (chat.type === 'group') {
      await leaveGroupChat(chat.id, userId);
      return;
    }
    // Direct chat, delete every message, then the chat doc itself.
    const msgSnap = await getDocs(collection(db, 'chats', chat.id, 'messages'));
    if (!msgSnap.empty) {
      const batch = writeBatch(db);
      msgSnap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      logOperation('delete', 'chats/messages');
    }
    await deleteDoc(doc(db, 'chats', chat.id));
    logOperation('delete', 'chats', chat.id);
  }));

  notify('Clearing notifications…');
  await clearActivityFeed(userId);

  notify('Removing your feedback and suggestions…');
  const allFeedback = await getAllFeedback();
  const ownFeedback = allFeedback.filter((f) => f.userId === userId);
  await Promise.all(ownFeedback.map((f) => deleteFeedback(f.id)));

  notify('Removing your activity history…');
  const allActivity = await getRecentActivity();
  const ownActivity = allActivity.filter((a) => a.userId === userId);
  await Promise.all(ownActivity.map((a) => deleteDoc(doc(db, 'activity', a.id))));
  if (ownActivity.length > 0) logOperation('delete', 'activity');

  notify('Deleting your profile…');
  await deleteDoc(doc(db, 'users', userId));
  logOperation('delete', 'users', userId);
}

// ============================================================================
// Lists, user-curated ordered sets of titles ("My Top 10", "Best Villains",
// "Movies to Watch With Friends"). Items are embedded as an ARRAY directly on
// the list doc rather than a subcollection: a list is small (bounded below)
// and only ever edited by its owner, so this keeps reading a whole list,
// reordering it, and adding/removing a single title all to exactly ONE read
// or ONE write, no subcollection fan-out, no N reorder writes. Comfortably
// under Firestore's 1MB doc limit even at the cap.
// ============================================================================
const MAX_LIST_ITEMS = 300;

export async function createList(userId, { title, description = '', isPublic = false, ownerName, ownerPhotoURL }) {
  const ref = await addDoc(collection(db, 'lists'), {
    ownerId: userId,
    ownerName: ownerName || 'Someone',
    ownerPhotoURL: ownerPhotoURL || null,
    title: (title || '').trim(),
    description: (description || '').trim(),
    coverUrl: null, // null = falls back to the first item's poster, resolved client-side
    items: [],
    itemCount: 0,
    isPublic: !!isPublic,
    likeCount: 0,
    saveCount: 0,
    followerCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  logOperation('write', 'lists', ref.id);
  return ref.id;
}

export async function updateListMeta(listId, { title, description, isPublic, coverUrl } = {}) {
  const updates = { updatedAt: serverTimestamp() };
  if (title != null) updates.title = title.trim();
  if (description != null) updates.description = description.trim();
  if (isPublic != null) updates.isPublic = isPublic;
  if (coverUrl !== undefined) updates.coverUrl = coverUrl;
  await updateDoc(doc(db, 'lists', listId), updates);
  logOperation('write', 'lists', listId);
}

export async function deleteList(listId) {
  await deleteDoc(doc(db, 'lists', listId));
  logOperation('delete', 'lists', listId);
}

export async function getList(listId) {
  const snap = await getDoc(doc(db, 'lists', listId));
  logOperation('read', 'lists', listId);
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

// A user's own lists (both private and public), for "My Lists" on
// Profile. Paginated, cursor-based (startAfter a doc snapshot), same shape
// as getPublicLists, this used to fetch the entire lists collection for
// the owner in one unbounded read and sort client-side specifically to
// avoid needing a composite index, which was fine while nobody had many
// lists but doesn't hold as a real limit. NOTE: needs a composite index
// (ownerId ASC, createdAt DESC), Firestore will offer a console link the
// first time this runs if it's missing.
const USER_LISTS_PAGE_SIZE = 30;
// For viewing someone ELSE's lists (e.g. their public profile), unlike
// getUserLists below, this explicitly filters isPublic == true in the
// query itself, matching the Firestore rule's shape (`resource.data.isPublic
// == true || isOwner(...)`). Firestore rejects a collection query outright
// if it can't verify every possible result satisfies the rule, so querying
// a non-owner's lists WITHOUT this filter (i.e. just calling getUserLists
// for someone else) fails as a permission error rather than quietly
// returning only their public ones, this is the safe, correct version for
// that case. May need a composite index (ownerId ASC, isPublic ASC,
// createdAt DESC) the first time it runs, Firestore's error will link
// straight to creating it if so.
export async function getUserPublicLists(userId, { pageSize = USER_LISTS_PAGE_SIZE } = {}) {
  const snap = await getDocs(query(
    collection(db, 'lists'),
    where('ownerId', '==', userId),
    where('isPublic', '==', true),
    orderBy('createdAt', 'desc'),
    limit(pageSize)
  ));
  logOperation('read', 'lists');
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function getUserLists(userId, { pageSize = USER_LISTS_PAGE_SIZE, cursor = null } = {}) {
  const constraints = [
    where('ownerId', '==', userId),
    orderBy('createdAt', 'desc'),
    limit(pageSize),
  ];
  if (cursor) constraints.push(startAfter(cursor));
  const snap = await getDocs(query(collection(db, 'lists'), ...constraints));
  logOperation('read', 'lists');
  return {
    lists: snap.docs.map((d) => ({ id: d.id, ...d.data() })),
    cursor: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
    hasMore: snap.docs.length === pageSize,
  };
}

export async function addItemToList(listId, item) {
  const ref = doc(db, 'lists', listId);
  const snap = await getDoc(ref);
  logOperation('read', 'lists', listId);
  if (!snap.exists()) return;
  const list = snap.data();
  const items = list.items || [];
  if (items.some((i) => i.contentId === item.contentId)) return; // already in the list
  if (items.length >= MAX_LIST_ITEMS) throw new Error(`Lists are capped at ${MAX_LIST_ITEMS} titles.`);
  const nextItems = [...items, {
    contentId: item.contentId,
    tmdbId: item.tmdbId ?? null,
    name: item.name,
    thumbnailUrl: item.thumbnailUrl || null,
    mediaType: item.mediaType || null,
    year: item.year ?? null,
  }];
  await updateDoc(ref, { items: nextItems, itemCount: nextItems.length, updatedAt: serverTimestamp() });
  logOperation('write', 'lists', listId);

  // "Something new from someone you follow", reuses the existing
  // list-follow relationship rather than a separate person-to-person
  // follow system: whoever follows THIS list gets notified when its
  // owner adds to it. Only fires for public lists with followers, so the
  // common case (a private, unfollowed list) costs nothing extra beyond
  // this one bounded subcollection read. Best-effort, same as the
  // engagement notifications above.
  if (list.isPublic && (list.followerCount || 0) > 0) {
    getDocs(collection(db, 'lists', listId, 'followers'))
      .then((followersSnap) => {
        const followerIds = followersSnap.docs.map((d) => d.id);
        return notifyUsers(followerIds, {
          type: 'list_new_item',
          userId: list.ownerId,
          userName: list.ownerName || 'Someone',
          contentId: listId,
          contentName: list.title || 'a list you follow',
          extra: { itemName: item.name },
        });
      })
      .catch((err) => captureException(err, { context: 'new-list-item follower notification', listId }));
  }
}

export async function removeItemFromList(listId, contentId) {
  const ref = doc(db, 'lists', listId);
  const snap = await getDoc(ref);
  logOperation('read', 'lists', listId);
  if (!snap.exists()) return;
  const nextItems = (snap.data().items || []).filter((i) => i.contentId !== contentId);
  await updateDoc(ref, { items: nextItems, itemCount: nextItems.length, updatedAt: serverTimestamp() });
  logOperation('write', 'lists', listId);
}

// Caller sends the whole reordered array back, one write, no per-item
// "move" operations to reconcile.
export async function reorderListItems(listId, orderedItems) {
  await updateDoc(doc(db, 'lists', listId), { items: orderedItems, updatedAt: serverTimestamp() });
  logOperation('write', 'lists', listId);
}

// Generic multi-recipient inbox fan-out, same doc shape logActivity and
// notifyChatMembers already use (type/userId/userName/contentId/
// contentName/extra/createdAt/read), just not tied to either of those
// two's specific "who gets notified" rules. Used for list engagement
// (like/save/follow) and new-item-in-a-followed-list notifications below,
// so those follow the one existing notification shape instead of
// inventing a second one.
async function notifyUsers(userIds, { type, userId, userName, contentId, contentName, extra }) {
  const targets = [...new Set(userIds)].filter((id) => id && id !== userId);
  if (targets.length === 0) return;
  const batch = writeBatch(db);
  targets.forEach((toId) => {
    const inboxRef = doc(collection(db, 'users', toId, 'inbox'));
    batch.set(inboxRef, {
      type,
      userId,
      userName: userName || 'Someone',
      contentId,
      contentName: contentName || null,
      extra: extra || null,
      createdAt: serverTimestamp(),
      read: false,
    });
  });
  await batch.commit();
  logOperation('write', 'users/inbox');
}

// --- Engagement (like / save / follow) ---
// Each is a tiny per-user existence doc at lists/{listId}/{kind}/{userId},
// "did I like/save/follow this" is a single getDoc, not a scan (same shape
// as the friends/watchlist subcollections elsewhere in this file). The
// counters on the list doc itself are the source of truth for what's
// SHOWN publicly; the subcollections only answer "did THIS viewer."
async function setListEngagement(listId, userId, kind, on) {
  const engRef = doc(db, 'lists', listId, kind, userId);
  const listRef = doc(db, 'lists', listId);
  const countField = { likes: 'likeCount', saves: 'saveCount', followers: 'followerCount' }[kind];
  if (on) {
    // `userId` is stored as a real FIELD, not just inferred from the doc
    // id, that's what makes getSavedListsForUser/getFollowedListsForUser
    // possible as a collectionGroup('saves'|'followers') query filtered on
    // userId, instead of having no way to ask "which lists has this
    // person saved" without scanning every list's subcollection.
    await setDoc(engRef, { userId, at: serverTimestamp() });
    await updateDoc(listRef, { [countField]: increment(1) })
      .catch((err) => captureException(err, { context: `${countField} increment (can drift a list's public count)`, listId }));
    // Notify the list owner, only on the "add" action (unlike/unsave/
    // unfollow stay silent, nobody needs a push for someone changing their
    // mind). Best-effort: a failure here shouldn't fail the like/save/
    // follow itself, so it's caught and swallowed rather than awaited
    // into the caller's try/catch.
    notifyListOwnerOfEngagement(listId, userId, kind).catch(() => {});
  } else {
    await deleteDoc(engRef);
    await updateDoc(listRef, { [countField]: increment(-1) })
      .catch((err) => captureException(err, { context: `${countField} decrement (can drift a list's public count)`, listId }));
  }
  logOperation(on ? 'write' : 'delete', `lists/${kind}`, listId);
}

async function notifyListOwnerOfEngagement(listId, actorId, kind) {
  const [listSnap, actorProfile] = await Promise.all([
    getDoc(doc(db, 'lists', listId)),
    getUserProfile(actorId),
  ]);
  if (!listSnap.exists()) return;
  const list = listSnap.data();
  if (!list.ownerId || list.ownerId === actorId) return; // don't notify yourself
  const type = { likes: 'list_like', saves: 'list_save', followers: 'list_follow' }[kind];
  await notifyUsers([list.ownerId], {
    type,
    userId: actorId,
    userName: actorProfile?.name || actorProfile?.displayName || 'Someone',
    contentId: listId,
    contentName: list.title || 'your list',
  });
}

export const likeList = (listId, userId) => setListEngagement(listId, userId, 'likes', true);
export const unlikeList = (listId, userId) => setListEngagement(listId, userId, 'likes', false);
export const saveList = (listId, userId) => setListEngagement(listId, userId, 'saves', true);
export const unsaveList = (listId, userId) => setListEngagement(listId, userId, 'saves', false);
export const followList = (listId, userId) => setListEngagement(listId, userId, 'followers', true);
export const unfollowList = (listId, userId) => setListEngagement(listId, userId, 'followers', false);

// Self-repair for likeCount/saveCount/followerCount drift, same pattern as
// reconcileFriendCount above. These counters are updated via increment()
// on every like/save/follow, which is fast but has no way to verify the
// write actually corresponds to a real engagement subdoc, current rules
// let any signed-in user update a public list's count fields directly,
// so a bad client (or a bug, or two racing writes) can drift the shown
// number away from the real count. Recomputing from the actual
// subcollections and correcting if they disagree, gated to once a day per
// list so this doesn't turn every list view into 3 extra reads. This is
// the mitigation half of the fix, the other half is tightening the
// rules so count fields can only move by ±1 per write and only alongside
// the matching engagement subdoc write, which isn't something this file
// can do (that lives in firestore.rules, not application code).
const LIST_COUNTS_RECONCILE_INTERVAL_MS = 24 * 60 * 60 * 1000;
const LIST_COUNTS_RECONCILE_KEY = (listId) => `listcounts_reconciled_${listId}`;

export async function reconcilePublicListCounts(listId) {
  try {
    const lastRun = await AsyncStorage.getItem(LIST_COUNTS_RECONCILE_KEY(listId));
    if (lastRun && Date.now() - Number(lastRun) < LIST_COUNTS_RECONCILE_INTERVAL_MS) return;
  } catch {
    // if AsyncStorage itself fails, fall through and just run it
  }

  const [likesSnap, savesSnap, followersSnap, listSnap] = await Promise.all([
    getDocs(collection(db, 'lists', listId, 'likes')),
    getDocs(collection(db, 'lists', listId, 'saves')),
    getDocs(collection(db, 'lists', listId, 'followers')),
    getDoc(doc(db, 'lists', listId)),
  ]);
  logOperation('read', 'lists/likes-saves-followers');
  if (!listSnap.exists()) return;

  const stored = listSnap.data();
  const updates = {};
  if ((stored.likeCount || 0) !== likesSnap.size) updates.likeCount = likesSnap.size;
  if ((stored.saveCount || 0) !== savesSnap.size) updates.saveCount = savesSnap.size;
  if ((stored.followerCount || 0) !== followersSnap.size) updates.followerCount = followersSnap.size;
  if (Object.keys(updates).length > 0) {
    await updateDoc(doc(db, 'lists', listId), updates);
    logOperation('write', 'lists', listId);
  }
  AsyncStorage.setItem(LIST_COUNTS_RECONCILE_KEY(listId), String(Date.now())).catch(() => {});
}

// One read per kind (3 tiny existence checks) to hydrate a list's like/
// save/follow button states on open, only ever paid by the person
// actually viewing that list.
export async function getListEngagementForUser(listId, userId) {
  if (!userId) return { liked: false, saved: false, following: false };
  const [likeSnap, saveSnap, followSnap] = await Promise.all([
    getDoc(doc(db, 'lists', listId, 'likes', userId)),
    getDoc(doc(db, 'lists', listId, 'saves', userId)),
    getDoc(doc(db, 'lists', listId, 'followers', userId)),
  ]);
  logOperation('read', 'lists/engagement', listId);
  return { liked: likeSnap.exists(), saved: saveSnap.exists(), following: followSnap.exists() };
}

// --- Discovery (Public Collections) ---
const PUBLIC_LISTS_PAGE_SIZE = 20;

// Newest-first, paginated. NOTE: needs a composite index (isPublic ASC,
// createdAt DESC), Firestore will refuse this query without one; either
// follow the console link from the first error, or add it via
// firestore.indexes.json. Cursor-based (startAfter a doc snapshot, not an
// offset) so paging in doesn't re-read everything before it.
export async function getPublicLists({ pageSize = PUBLIC_LISTS_PAGE_SIZE, cursor = null } = {}) {
  const constraints = [
    where('isPublic', '==', true),
    orderBy('createdAt', 'desc'),
    limit(pageSize),
  ];
  if (cursor) constraints.push(startAfter(cursor));
  const snap = await getDocs(query(collection(db, 'lists'), ...constraints));
  logOperation('read', 'lists/discover');
  return {
    lists: snap.docs.map((d) => ({ id: d.id, ...d.data() })),
    cursor: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
    hasMore: snap.docs.length === pageSize,
  };
}

// Batched list-doc lookup, same `where(documentId(), 'in', chunk)`
// pattern as getUsersByIds above, so hydrating N list ids (from a
// collectionGroup query below) costs ceil(N/30) reads, not N.
async function getListsByIds(listIds) {
  const uniqueIds = [...new Set(listIds)].filter(Boolean);
  if (uniqueIds.length === 0) return [];
  const chunks = [];
  for (let i = 0; i < uniqueIds.length; i += 30) chunks.push(uniqueIds.slice(i, i + 30));
  const snaps = await Promise.all(
    chunks.map((chunk) => getDocs(query(collection(db, 'lists'), where(documentId(), 'in', chunk))))
  );
  logOperation('read', 'lists');
  const map = new Map();
  snaps.forEach((snap) => snap.docs.forEach((d) => map.set(d.id, { id: d.id, ...d.data() })));
  // Preserve the order lists were saved/followed in (most recent first),
  // which the 'in' query above doesn't guarantee on its own.
  return uniqueIds.map((id) => map.get(id)).filter(Boolean);
}

// "Lists you've saved", a collectionGroup query across every list's
// saves/{userId} subcollection at once, filtered to just this viewer's own
// docs, then one batched read to hydrate the actual list data. NOTE: needs
// a composite index scoped as "Collection group" on the `saves`
// subcollection: userId ASC, at DESC. Firestore will offer a console link
// to create it the first time this query actually runs.
export async function getSavedListsForUser(userId, { pageSize = 50 } = {}) {
  if (!userId) return [];
  const snap = await getDocs(
    query(collectionGroup(db, 'saves'), where('userId', '==', userId), orderBy('at', 'desc'), limit(pageSize))
  );
  logOperation('read', 'lists/saves');
  const listIds = snap.docs.map((d) => d.ref.parent.parent.id);
  return getListsByIds(listIds);
}

// Same shape as getSavedListsForUser, for the followers subcollection,
// needs the equivalent collection-group composite index (userId ASC, at
// DESC) on `followers`.
export async function getFollowedListsForUser(userId, { pageSize = 50 } = {}) {
  if (!userId) return [];
  const snap = await getDocs(
    query(collectionGroup(db, 'followers'), where('userId', '==', userId), orderBy('at', 'desc'), limit(pageSize))
  );
  logOperation('read', 'lists/followers');
  const listIds = snap.docs.map((d) => d.ref.parent.parent.id);
  return getListsByIds(listIds);
}

// ============================================================================
// Following (actors/directors), a user's own subcollection of TMDb people
// they follow, exactly the same shape as watchlist above: doc id is the
// TMDb person id, a handful of denormalized fields for rendering the list
// without a second fetch, nothing about the person duplicated beyond that.
// The actual filmography/bio/photo stays live TMDb data, fetched fresh by
// ActorScreen/getPersonCredits, this subcollection only ever answers "who
// does this user follow," never "who is this person."
// ============================================================================
export async function followPerson(userId, { personId, name, profileUrl, department }) {
  const ref = doc(db, 'users', userId, 'following', String(personId));
  const result = await setDoc(ref, {
    personId: String(personId),
    name,
    profileUrl: profileUrl || null,
    department: department || null,
    followedAt: serverTimestamp(),
  });
  bumpMyRatingsVersion();
  logOperation('write', 'users/following', String(personId));
  return result;
}

export async function unfollowPerson(userId, personId) {
  const ref = doc(db, 'users', userId, 'following', String(personId));
  const result = await deleteDoc(ref);
  bumpMyRatingsVersion();
  logOperation('delete', 'users/following', String(personId));
  return result;
}

// Whole list at once, capped, for callers that just need to build a
// membership Set (ContentDetailScreen's cast-follow-state, TMDbSearchScreen)
// or a count (Profile), not an incrementally-loaded UI. Capped at a
// generous size rather than truly unbounded, nobody realistically follows
// hundreds of actors, so this is bounded without behaving any differently
// for real accounts. FollowedPeopleScreen itself uses the paginated
// getFollowedPeoplePage below instead of this.
const FOLLOWED_PEOPLE_CAP = 300;
export async function getFollowedPeople(userId) {
  const q = query(collection(db, 'users', userId, 'following'), orderBy('followedAt', 'desc'), limit(FOLLOWED_PEOPLE_CAP));
  const snap = await getDocs(q);
  logOperation('read', 'users/following');
  return snap.docs.map((d) => ({ ...d.data() }));
}

// Paginated, cursor-based version for FollowedPeopleScreen's own "load
// more on scroll" list, same {items, cursor, hasMore} shape as
// getPublicLists/getUserLists.
const FOLLOWED_PEOPLE_PAGE_SIZE = 30;
export async function getFollowedPeoplePage(userId, { pageSize = FOLLOWED_PEOPLE_PAGE_SIZE, cursor = null } = {}) {
  const constraints = [orderBy('followedAt', 'desc'), limit(pageSize)];
  if (cursor) constraints.push(startAfter(cursor));
  const snap = await getDocs(query(collection(db, 'users', userId, 'following'), ...constraints));
  logOperation('read', 'users/following');
  return {
    people: snap.docs.map((d) => ({ ...d.data() })),
    cursor: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
    hasMore: snap.docs.length === pageSize,
  };
}

// Single-person check (ActorScreen's own follow button), one cheap getDoc
// rather than pulling the whole list just to check one id.
export async function isFollowingPerson(userId, personId) {
  const ref = doc(db, 'users', userId, 'following', String(personId));
  const snap = await getDoc(ref);
  logOperation('read', 'users/following', String(personId));
  return snap.exists();
}
export async function getFollowedListsFeaturing(userId, contentId) {
  const lists = await getFollowedListsForUser(userId);
  return lists.filter((list) => (list.items || []).some((i) => i.contentId === contentId));
}
