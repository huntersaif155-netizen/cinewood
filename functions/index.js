const { onSchedule } = require('firebase-functions/v2/scheduler');
const { onRequest } = require('firebase-functions/v2/https');
const functionsV1 = require('firebase-functions/v1'); // Auth lifecycle triggers (onDelete) are v1-only
const logger = require('firebase-functions/logger');
const admin = require('firebase-admin');

admin.initializeApp();
const db = admin.firestore();

// ---------------------------------------------------------------------------
// Cinewood — proactive push nudges
// ---------------------------------------------------------------------------
// Everything else in this app's notifications is REACTIVE — a push fires
// because someone did something to you (rated something, sent a message,
// added you as a friend) and the client fires it right then. Nothing runs
// if nobody's actively using the app.
//
// This runs on a daily schedule instead, and looks for two things worth
// surfacing even when nothing "happened":
//   1. "N friends rated a movie you haven't seen" — social proof pulls
//      people back in.
//   2. "New release in your top genre" — the recency-weighted taste
//      profile (same one that drives Home's recommendation rows) already
//      knows what you like; this is where that actually pays for itself
//      by reaching you, not just waiting for you to open the app.
//
// At most ONE push per user per run, so this never feels spammy. Every
// nudge sent is recorded in `users/{uid}/sentNudges/{key}` so the same
// title never nudges the same person twice within COOLDOWN_DAYS.
// ---------------------------------------------------------------------------

const RECENT_RATING_WINDOW_DAYS = 3;   // "recently" for the friends-rated nudge
const MIN_FRIEND_RATERS = 3;           // how many friends must've rated it
const NEW_RELEASE_WINDOW_DAYS = 14;    // "new" for the genre-release nudge
const NUDGE_COOLDOWN_DAYS = 21;        // don't re-nudge the same title inside this window
const EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send';

// Same public read-only TMDb v4 bearer token already shipped in the app's
// own JS bundle (src/services/tmdb.js) — not a secret, safe to reuse here.
// For a production setup, move this into a Firebase secret instead:
//   firebase functions:secrets:set TMDB_TOKEN
const TMDB_TOKEN =
  'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiI3OTM3OTA5ZmNhMDIzZGRjNjVlMjg5YTRhYjg5OWI0NCIsIm5iZiI6MTc4NTEwNzUzNS41NTEsInN1YiI6IjZhNjY5NDRmNzY5ZjcyZTczMjYzMzQ0MCIsInNjb3BlcyI6WyJhcGlfcmVhZCJdLCJ2ZXJzaW9uIjoxfQ.zJZbUZCHc2M5P6MEvkbqmhy0NxpbB6Ll82E6ZuDnNq4';

const MOVIE_GENRES = [
  { id: 28, name: 'Action' }, { id: 12, name: 'Adventure' }, { id: 16, name: 'Animation' },
  { id: 35, name: 'Comedy' }, { id: 80, name: 'Crime' }, { id: 99, name: 'Documentary' },
  { id: 18, name: 'Drama' }, { id: 10751, name: 'Family' }, { id: 14, name: 'Fantasy' },
  { id: 36, name: 'History' }, { id: 27, name: 'Horror' }, { id: 10402, name: 'Music' },
  { id: 9648, name: 'Mystery' }, { id: 10749, name: 'Romance' }, { id: 878, name: 'Sci-Fi' },
  { id: 53, name: 'Thriller' }, { id: 10752, name: 'War' }, { id: 37, name: 'Western' },
];

function daysAgo(n) {
  return admin.firestore.Timestamp.fromMillis(Date.now() - n * 24 * 60 * 60 * 1000);
}

// ─── TMDb ────────────────────────────────────────────────────────────────

async function fetchTopNewReleaseForGenre(genreName) {
  const genre = MOVIE_GENRES.find((g) => g.name === genreName);
  if (!genre) return null;

  const minDate = new Date(Date.now() - NEW_RELEASE_WINDOW_DAYS * 24 * 60 * 60 * 1000)
    .toISOString().slice(0, 10);
  const params = new URLSearchParams({
    include_adult: 'false',
    language: 'en-US',
    sort_by: 'popularity.desc',
    'primary_release_date.gte': minDate,
    with_genres: String(genre.id),
    page: '1',
  });

  try {
    const res = await fetch(`https://api.themoviedb.org/3/discover/movie?${params.toString()}`, {
      headers: { Authorization: `Bearer ${TMDB_TOKEN}` },
    });
    if (!res.ok) return null;
    const data = await res.json();
    const top = (data.results || [])[0];
    if (!top) return null;
    return {
      tmdbId: String(top.id),
      name: top.title,
      posterPath: top.poster_path,
      releaseDate: top.release_date,
    };
  } catch (err) {
    logger.warn(`TMDb discover failed for genre ${genreName}`, err.message);
    return null;
  }
}

// ─── Expo push ───────────────────────────────────────────────────────────

async function sendExpoPushBatch(messages) {
  const CHUNK = 100;
  for (let i = 0; i < messages.length; i += CHUNK) {
    const chunk = messages.slice(i, i + CHUNK);
    try {
      await fetch(EXPO_PUSH_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(chunk),
      });
    } catch (err) {
      logger.warn('Expo push batch failed', err.message);
    }
  }
}

// ─── Main job ────────────────────────────────────────────────────────────

async function runNudgeJob() {
  const startedAt = Date.now();

  // 1. All content, once — used to resolve genres/tmdbIds/names for every
  //    user below instead of one read per user.
  const contentSnap = await db.collection('content').get();
  const contentMap = new Map();
  contentSnap.forEach((d) => contentMap.set(d.id, { id: d.id, ...d.data() }));

  // 2. Recent "rated" activity — groups into contentId -> Set(raterUid).
  const activitySnap = await db.collection('activity')
    .where('type', '==', 'rated')
    .where('createdAt', '>=', daysAgo(RECENT_RATING_WINDOW_DAYS))
    .get();
  const ratersByContent = new Map();
  activitySnap.forEach((d) => {
    const { userId, contentId } = d.data();
    if (!userId || !contentId) return;
    if (!ratersByContent.has(contentId)) ratersByContent.set(contentId, new Set());
    ratersByContent.get(contentId).add(userId);
  });

  // 3. Every user with a push token registered.
  const usersSnap = await db.collection('users').get();
  const candidateUsers = usersSnap.docs.filter((d) => !!d.data().pushToken);

  const newReleaseCache = new Map(); // genreName -> release (or null), computed at most once per genre this run
  const pushMessages = [];
  const sentNudgeWrites = [];
  let friendsNudgeCount = 0;
  let genreNudgeCount = 0;

  for (const userDoc of candidateUsers) {
    const uid = userDoc.id;
    const user = userDoc.data();

    // Friends.
    const friendsSnap = await db.collection('users').doc(uid).collection('friends').get();
    const friendIds = new Set(friendsSnap.docs.map((d) => d.id));

    // This user's own ratings, via a collectionGroup query — only reads
    // THEIR ratings (indexed on userId), not every rating in the app.
    const ratingsSnap = await db.collectionGroup('ratings').where('userId', '==', uid).get();
    const ratedContentIds = new Set();
    const genreStats = new Map(); // genre -> { sum, count }
    ratingsSnap.forEach((d) => {
      const contentId = d.ref.parent.parent.id;
      ratedContentIds.add(contentId);
      const stars = d.data().stars || 0;
      const content = contentMap.get(contentId);
      (content?.genres || []).forEach((g) => {
        const entry = genreStats.get(g) || { sum: 0, count: 0 };
        entry.sum += stars;
        entry.count += 1;
        genreStats.set(g, entry);
      });
    });
    const ratedTmdbIds = new Set(
      [...ratedContentIds].map((id) => contentMap.get(id)?.tmdbId).filter(Boolean)
    );

    // Already-sent nudges, for cooldown de-dupe.
    const sentSnap = await db.collection('users').doc(uid).collection('sentNudges')
      .where('sentAt', '>=', daysAgo(NUDGE_COOLDOWN_DAYS))
      .get();
    const recentlySentKeys = new Set(sentSnap.docs.map((d) => d.id));

    let chosen = null; // { title, body, data, nudgeKey }

    // --- Nudge 1: friends rated something you haven't seen ---
    let bestCandidate = null;
    ratersByContent.forEach((raterSet, contentId) => {
      if (ratedContentIds.has(contentId)) return;
      if (recentlySentKeys.has(contentId)) return;
      const overlap = [...raterSet].filter((r) => friendIds.has(r) && r !== uid);
      if (overlap.length >= MIN_FRIEND_RATERS) {
        if (!bestCandidate || overlap.length > bestCandidate.count) {
          bestCandidate = { contentId, count: overlap.length };
        }
      }
    });
    if (bestCandidate) {
      const content = contentMap.get(bestCandidate.contentId);
      if (content) {
        chosen = {
          title: 'Your friends are watching 👀',
          body: `${bestCandidate.count} friend${bestCandidate.count === 1 ? '' : 's'} rated ${content.name} — you haven't seen it yet.`,
          data: { type: 'nudge_friends_rated', contentId: content.id },
          nudgeKey: bestCandidate.contentId,
        };
        friendsNudgeCount += 1;
      }
    }

    // --- Nudge 2: new release in your top genre (only if no nudge 1) ---
    if (!chosen && genreStats.size > 0) {
      const topGenre = [...genreStats.entries()]
        .map(([genre, s]) => ({ genre, avg: s.sum / s.count, count: s.count }))
        .filter((g) => g.avg >= 7) // only nudge toward genres they actually like
        .sort((a, b) => b.avg - a.avg || b.count - a.count)[0]?.genre;

      if (topGenre) {
        if (!newReleaseCache.has(topGenre)) {
          newReleaseCache.set(topGenre, await fetchTopNewReleaseForGenre(topGenre));
        }
        const release = newReleaseCache.get(topGenre);
        const nudgeKey = release ? `genre_${release.tmdbId}` : null;
        if (release && !ratedTmdbIds.has(release.tmdbId) && !recentlySentKeys.has(nudgeKey)) {
          chosen = {
            title: `New in ${topGenre} 🎬`,
            body: `${release.name} just landed — right up your alley.`,
            data: { type: 'nudge_new_release', tmdbId: release.tmdbId },
            nudgeKey,
          };
          genreNudgeCount += 1;
        }
      }
    }

    if (chosen && typeof user.pushToken === 'string' && user.pushToken.startsWith('ExponentPushToken')) {
      pushMessages.push({
        to: user.pushToken,
        title: chosen.title,
        body: chosen.body,
        data: chosen.data,
        sound: 'default',
      });
      sentNudgeWrites.push(
        db.collection('users').doc(uid).collection('sentNudges').doc(chosen.nudgeKey)
          .set({ sentAt: admin.firestore.FieldValue.serverTimestamp(), type: chosen.data.type })
      );
    }
  }

  await sendExpoPushBatch(pushMessages);
  await Promise.all(sentNudgeWrites);

  const summary = {
    usersChecked: candidateUsers.length,
    pushesSent: pushMessages.length,
    friendsNudgeCount,
    genreNudgeCount,
    durationMs: Date.now() - startedAt,
  };
  logger.info('Nudge job complete', summary);
  return summary;
}

// Runs once a day. Cloud Scheduler's timezone list uses IANA names —
// change this if most of your users aren't in Pakistan.
exports.dailyPushNudges = onSchedule(
  { schedule: 'every day 18:00', timeZone: 'Asia/Karachi', region: 'us-central1' },
  async () => { await runNudgeJob(); }
);

// ---------------------------------------------------------------------------
// Auto-delete a departed user's reviews (safety net)
// ---------------------------------------------------------------------------
// The in-app "Delete my account" flow already cleans up a user's own
// ratings/reviews as part of deleteAllUserData() in db.js. This trigger is
// the backstop for anything that bypasses that flow — the account getting
// removed some other way (Firebase Console, an admin action, a client
// crash mid-deletion) shouldn't leave that person's reviews sitting
// visible on other people's screens forever. Fires automatically whenever
// a Firebase Auth account is deleted, no client involvement needed.
exports.cleanupDeletedUserReviews = functionsV1.auth.user().onDelete(async (user) => {
  const uid = user.uid;

  // Every rating this person left, anywhere — collectionGroup query on
  // `ratings` filtered by userId (same index the push-nudge job already
  // needs, so nothing new to add in firestore.indexes.json).
  const ratingsSnap = await db.collectionGroup('ratings').where('userId', '==', uid).get();
  for (const ratingDoc of ratingsSnap.docs) {
    const commentsSnap = await ratingDoc.ref.collection('comments').get();
    const batch = db.batch();
    commentsSnap.docs.forEach((c) => batch.delete(c.ref));
    batch.delete(ratingDoc.ref);
    await batch.commit();
  }
  logger.info(`Removed ${ratingsSnap.size} review(s) for deleted user ${uid}`);

  // Same friendCount-clamp fix as the client — a friend list still
  // pointing at a deleted account, or a count that drifted negative,
  // shouldn't linger just because cleanup happened outside the app.
  const friendsSnap = await db.collection('users').doc(uid).collection('friends').get();
  for (const friendDoc of friendsSnap.docs) {
    const friendId = friendDoc.id;
    await db.runTransaction(async (tx) => {
      const friendRef = db.collection('users').doc(friendId);
      const friendSnap = await tx.get(friendRef);
      if (!friendSnap.exists) return;
      const current = friendSnap.data().friendCount || 0;
      tx.delete(db.collection('users').doc(friendId).collection('friends').doc(uid));
      tx.update(friendRef, { friendCount: Math.max(0, current - 1) });
    });
  }
  logger.info(`Cleaned up ${friendsSnap.size} friendship(s) for deleted user ${uid}`);
});

// One-time cleanup for reviews left behind by accounts deleted BEFORE
// cleanupDeletedUserReviews existed above — that trigger only catches
// deletions from now on, it can't retroactively clean up old orphaned
// reviews. Deploy, hit this function's URL once, then delete it (or just
// never call it again) — it's not meant to be a permanent endpoint.
exports.cleanupOrphanedReviewsOnce = onRequest({ region: 'us-central1' }, async (req, res) => {
  try {
    const validUids = new Set();
    let pageToken;
    do {
      const page = await admin.auth().listUsers(1000, pageToken);
      page.users.forEach((u) => validUids.add(u.uid));
      pageToken = page.pageToken;
    } while (pageToken);

    const ratingsSnap = await db.collectionGroup('ratings').get();
    let removed = 0;
    for (const ratingDoc of ratingsSnap.docs) {
      const userId = ratingDoc.data().userId;
      if (userId && validUids.has(userId)) continue; // still a real account — leave it
      const commentsSnap = await ratingDoc.ref.collection('comments').get();
      const batch = db.batch();
      commentsSnap.docs.forEach((c) => batch.delete(c.ref));
      batch.delete(ratingDoc.ref);
      await batch.commit();
      removed += 1;
    }

    logger.info(`One-time cleanup: removed ${removed} orphaned review(s)`);
    res.status(200).json({ scanned: ratingsSnap.size, removed });
  } catch (err) {
    logger.error('Orphaned review cleanup failed', err);
    res.status(500).json({ error: err.message });
  }
});

// (Firebase will print it after `firebase deploy --only functions`).
// Remove or add auth before shipping if you don't want this publicly callable.
exports.runPushNudgesNow = onRequest({ region: 'us-central1' }, async (req, res) => {
  try {
    const summary = await runNudgeJob();
    res.status(200).json(summary);
  } catch (err) {
    logger.error('Manual nudge run failed', err);
    res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// TMDb proxy
// ---------------------------------------------------------------------------
// The client (src/services/tmdb.js) used to carry the TMDb bearer token
// directly in the app bundle — readable by anyone who unpacks the app.
// This function is the fix: the client sends only the TMDb API *path* it
// wants (e.g. "/search/multi?query=batman"), this function attaches the
// real token server-side and forwards the request, and the token never
// ships to a device again.
//
// `path` is restricted to TMDb's own API shape (must start with "/") so
// this can't be turned into an open proxy to arbitrary URLs.
exports.tmdbProxy = onRequest({ region: 'us-central1', cors: true }, async (req, res) => {
  const path = req.query.path;
  if (typeof path !== 'string' || !path.startsWith('/')) {
    res.status(400).json({ error: 'Missing or invalid "path" query param' });
    return;
  }
  try {
    const upstream = await fetch(`https://api.themoviedb.org/3${path}`, {
      headers: { Authorization: `Bearer ${TMDB_TOKEN}` },
    });
    const body = await upstream.text();
    res.status(upstream.status).set('Content-Type', 'application/json').send(body);
  } catch (err) {
    logger.error('tmdbProxy fetch failed', err);
    res.status(502).json({ error: 'Upstream TMDb request failed' });
  }
});
