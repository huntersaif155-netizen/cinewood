import AsyncStorage from '@react-native-async-storage/async-storage';
import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';
import { getUserRatings, updateContentRuntime } from './db';
import { getRuntimeMinutes } from './tmdb';
import { sendPushNotifications } from './notifications';

// Cinewood doesn't run any scheduled server-side jobs for the DATA itself
// (everything else in this app — badges, rarity stats, etc. — is computed
// on demand from Firestore data, not via a Cloud Function cron), so
// Wrapped's stats follow the same pattern: there's nothing "generated"
// ahead of time to go stale or fail silently. Viewing a period's Wrapped
// just recomputes it live from that period's ratings, every time. That's
// also exactly why the Developer Tools "preview" buttons work at all —
// they're not checking whether some scheduled job ran, they're just
// calling this function with an arbitrary date to confirm the computation
// itself is correct.
//
// The ANNOUNCEMENT that a new monthly Wrapped is ready (the inbox entry +
// push notification) is handled entirely client-side by
// checkAndAnnounceMonthlyWrapped() below — this project has no Firebase
// Cloud Functions deployment available (no Blaze plan), so there is no
// real server-side scheduler to hand this to. See that function's comment
// for exactly what that tradeoff means and how duplicates are avoided
// anyway. This file's other job is the deterministic math both the
// announcer and the client agree on: which month is "the previous
// completed month" and how long that month's Wrapped stays "current"
// once it's announced.

const MONTHLY_WRAPPED_EXPIRY_DAYS = 5;

function toDate(ts) {
  if (!ts) return null;
  return ts.toDate ? ts.toDate() : new Date(ts);
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

// Local (device-timezone) Y-M-D key — NOT toISOString(), which converts to
// UTC first and can silently shift a rating made late at night onto the
// wrong calendar date depending on the user's offset. Every date bucket in
// this file is keyed off the same local-time convention the rest of the
// app already uses to display timestamps (toLocaleDateString with no
// explicit timeZone), so "most active day" lines up with what the user
// actually saw on their own clock.
function localDateKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function isInPeriod(date, period, refDate) {
  if (period === 'year') return date.getFullYear() === refDate.getFullYear();
  return date.getFullYear() === refDate.getFullYear() && date.getMonth() === refDate.getMonth();
}

export function periodLabel(period, refDate) {
  if (period === 'year') return String(refDate.getFullYear());
  return refDate.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

// --- Monthly Wrapped lifecycle -------------------------------------------
// A monthly Wrapped always summarizes the previous COMPLETED month, and is
// only ever considered "current" for a fixed window after it's announced:
// available starting the 1st of the following month, expired 5 days later.
// Both checkAndAnnounceMonthlyWrapped() below (deciding whether to
// announce) and WrappedScreen (deciding whether a bell/push-opened Wrapped
// still shows as current) call these, so the rule lives in exactly one
// place.

// Returns a Date safely inside the previous calendar month (its 1st, at
// local midnight) relative to `now`. Always used as `refDate` for the
// monthly notification — `isInPeriod` above only reads year/month off it,
// so the 1st is a safe, DST/leap-year-proof choice (no "day 31 doesn't
// exist in this month" edge case to worry about).
export function getPreviousMonthRefDate(now = new Date()) {
  return new Date(now.getFullYear(), now.getMonth() - 1, 1);
}

// The window during which the monthly Wrapped for `refDate`'s month is
// considered "current" — i.e. the one a fresh bell/push notification would
// point at. `availableFrom` is the 1st of the month AFTER refDate (local
// midnight); `expiresAt` is exactly MONTHLY_WRAPPED_EXPIRY_DAYS later, so
// day 1 through day 5 are available and day 6 (00:00) is expired.
export function getMonthlyWrappedWindow(refDate) {
  const availableFrom = new Date(refDate.getFullYear(), refDate.getMonth() + 1, 1);
  const expiresAt = new Date(availableFrom);
  expiresAt.setDate(availableFrom.getDate() + MONTHLY_WRAPPED_EXPIRY_DAYS);
  return { availableFrom, expiresAt };
}

// Deterministic availability check — no UI flag, just "is `now` inside the
// window for this refDate's month". Used to decide whether a Wrapped
// opened via the notification bell/push should render normally or show
// the "this Wrapped has expired" state. Chat-shared Wrapped and Developer
// Tools previews intentionally do NOT call this — a friend should still be
// able to open a Wrapped someone sent them last week, and Dev Tools needs
// to preview arbitrary periods regardless of the calendar.
export function isMonthlyWrappedCurrent(refDate, now = new Date()) {
  const { availableFrom, expiresAt } = getMonthlyWrappedWindow(refDate);
  return now >= availableFrom && now < expiresAt;
}

// Returns { period, refDate, isEmpty } when there's nothing to show, or
// the full stat set otherwise. `refDate` just needs to fall somewhere
// inside the period being summarized — computeWrapped derives the actual
// boundaries from it.
export async function computeWrapped(userId, { period = 'month', refDate = new Date() } = {}) {
  if (!userId) return { period, refDate, isEmpty: true };

  const pairs = await getUserRatings(userId);
  const inPeriod = pairs
    .map((p) => ({ ...p, date: toDate(p.rating.createdAt) }))
    .filter((p) => p.date && isInPeriod(p.date, period, refDate));

  if (inPeriod.length === 0) {
    return { period, refDate, isEmpty: true, label: periodLabel(period, refDate) };
  }

  // Same backfill Profile's "hours watched" already does: fetch the real
  // runtime from TMDb for anything missing it and persist it to the
  // content doc, so this is exact rather than a guessed average, and
  // every other screen that reads runtimeMinutes benefits from the same
  // fetch. Only titles actually in this period are backfilled — no need
  // to fetch runtimes for the person's entire history just to show one
  // month's Wrapped.
  const missingRuntime = inPeriod.filter((p) => !p.content?.runtimeMinutes && p.content?.tmdbId);
  if (missingRuntime.length > 0) {
    const CONCURRENCY = 5;
    for (let i = 0; i < missingRuntime.length; i += CONCURRENCY) {
      const slice = missingRuntime.slice(i, i + CONCURRENCY);
      const results = await Promise.all(
        slice.map((p) =>
          getRuntimeMinutes(p.content.tmdbId, p.content.mediaType)
            .then((mins) => ({ contentId: p.content.id, mins }))
            .catch(() => null)
        )
      );
      const found = results.filter((r) => r?.mins);
      if (found.length === 0) continue;
      await Promise.all(found.map(({ contentId, mins }) => updateContentRuntime(contentId, mins).catch(() => {})));
      found.forEach(({ contentId, mins }) => {
        const p = inPeriod.find((x) => x.content.id === contentId);
        if (p) p.content = { ...p.content, runtimeMinutes: mins };
      });
    }
  }

  let ratingSum = 0;
  let minutesTotal = 0;
  const genreCounts = {};
  // Per-CALENDAR-DATE aggregation (not per-weekday) — this is the fix for
  // the "most active day" bug. dayStats is keyed by localDateKey so
  // "Sunday, August 9" and "Sunday, August 16" are two separate buckets
  // instead of both being folded into just "Sunday".
  const dayStats = new Map();
  let topRated = inPeriod[0];
  let lowestRated = inPeriod[0];

  for (const p of inPeriod) {
    const stars = p.rating.stars || 0;
    ratingSum += stars;

    // Whatever TMDb actually reports — no guessed fallback. A handful of
    // titles TMDb has no runtime for at all (rare) just contribute 0
    // rather than a fabricated number, since it's better to slightly
    // undercount hours than for the "hours watched" figure to secretly be
    // partly made up.
    const minutes = p.content?.runtimeMinutes || 0;
    minutesTotal += minutes;

    (p.content?.genres || []).forEach((g) => { genreCounts[g] = (genreCounts[g] || 0) + 1; });

    const dateKey = localDateKey(p.date);
    let day = dayStats.get(dateKey);
    if (!day) {
      day = {
        dateKey,
        date: new Date(p.date.getFullYear(), p.date.getMonth(), p.date.getDate()),
        weekday: p.date.toLocaleDateString(undefined, { weekday: 'long' }),
        titlesRated: 0,
        minutesTotal: 0,
        ratingSum: 0,
        highestRating: -Infinity,
        lowestRating: Infinity,
        topTitleName: null,
      };
      dayStats.set(dateKey, day);
    }
    day.titlesRated += 1;
    day.minutesTotal += minutes;
    day.ratingSum += stars;
    if (stars > day.highestRating) {
      day.highestRating = stars;
      day.topTitleName = p.content?.name || day.topTitleName;
    }
    if (stars < day.lowestRating) day.lowestRating = stars;

    if (stars > (topRated.rating.stars || 0)) topRated = p;
    if (stars < (lowestRated.rating.stars || 0)) lowestRated = p;
  }

  const topGenres = Object.entries(genreCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name]) => name);

  // Busiest DATE, not busiest weekday. Tie-break deterministically: most
  // titles first, then most hours watched, then highest average rating
  // that day, then — if still tied — the earliest date wins, so the same
  // input always produces the same answer.
  const busiestEntry = [...dayStats.values()].sort((a, b) => (
    b.titlesRated - a.titlesRated
    || b.minutesTotal - a.minutesTotal
    || (b.ratingSum / b.titlesRated) - (a.ratingSum / a.titlesRated)
    || a.dateKey.localeCompare(b.dateKey)
  ))[0] || null;

  const mostActiveDay = busiestEntry ? {
    dateKey: busiestEntry.dateKey,
    date: busiestEntry.date,
    weekday: busiestEntry.weekday,
    titlesRated: busiestEntry.titlesRated,
    hoursWatched: Math.round((busiestEntry.minutesTotal / 60) * 10) / 10,
    averageRating: Math.round((busiestEntry.ratingSum / busiestEntry.titlesRated) * 10) / 10,
    highestRating: busiestEntry.highestRating,
    lowestRating: busiestEntry.lowestRating,
    topTitleName: busiestEntry.topTitleName,
  } : null;

  return {
    period, refDate, isEmpty: false,
    label: periodLabel(period, refDate),
    totalRatings: inPeriod.length,
    avgRating: Math.round((ratingSum / inPeriod.length) * 10) / 10,
    hoursWatched: Math.round(minutesTotal / 60),
    topGenres,
    topRated: { content: topRated.content, stars: topRated.rating.stars },
    lowestRated: { content: lowestRated.content, stars: lowestRated.rating.stars },
    mostActiveDay,
  };
}

// --- Monthly Wrapped announcement (client-side, no backend) --------------
// Without a deployed Cloud Function to hand the "1st of the month" trigger
// to, this is the safest available stand-in: on app launch, each user's
// OWN device checks whether it's inside that month's 5-day availability
// window and — if so, and only the first time — writes its own inbox
// entry and sends itself a push via the same client-side Expo push call
// notifyChatMembers()/logActivity() already use (see sendPushNotifications
// in notifications.js; there's genuinely no backend involved in ANY push
// this app sends, monthly Wrapped included).
//
// This is honestly not a true proactive server push — if someone doesn't
// open the app at all during the 1st-5th, they won't get notified until
// they next do. What it DOES guarantee, deterministically:
//   - never fires outside the availability window (isMonthlyWrappedCurrent
//     gates it before touching Firestore at all)
//   - never double-announces: a deterministic inbox doc ID
//     (`wrapped_{YYYY-MM}`) is the source of truth, checked via Firestore
//     before writing, so a second device (or a cleared AsyncStorage cache
//     on the same device) still can't produce a second entry or a second
//     push for the same month
//   - never announces an empty month (computeWrapped's isEmpty check runs
//     first)
const WRAPPED_ANNOUNCED_FLAG = (uid, periodKey) => `wrapped_announced_${uid}_${periodKey}`;

function monthlyPeriodKey(refDate) {
  return `${refDate.getFullYear()}-${pad2(refDate.getMonth() + 1)}`;
}

export async function checkAndAnnounceMonthlyWrapped(userId, userName) {
  if (!userId) return;
  const now = new Date();
  const refDate = getPreviousMonthRefDate(now);
  // Outside the window: zero Firestore reads, ~25 days a month.
  if (!isMonthlyWrappedCurrent(refDate, now)) return;

  const periodKey = monthlyPeriodKey(refDate);
  const flagKey = WRAPPED_ANNOUNCED_FLAG(userId, periodKey);

  // Fast local skip — avoids a Firestore read on every single app open
  // during the window once this device already knows the answer.
  const alreadyFlagged = await AsyncStorage.getItem(flagKey).catch(() => null);
  if (alreadyFlagged) return;

  const inboxRef = doc(db, 'users', userId, 'inbox', `wrapped_${periodKey}`);
  const existing = await getDoc(inboxRef).catch(() => null);
  if (existing?.exists()) {
    AsyncStorage.setItem(flagKey, '1').catch(() => {});
    return;
  }

  const data = await computeWrapped(userId, { period: 'month', refDate }).catch(() => null);
  if (!data || data.isEmpty) {
    // Nothing to announce — but still flag it, so an inactive month
    // doesn't re-run this whole check (including the computeWrapped call)
    // on every app open for the rest of the window.
    AsyncStorage.setItem(flagKey, '1').catch(() => {});
    return;
  }

  const label = periodLabel('month', refDate);
  const monthName = refDate.toLocaleDateString(undefined, { month: 'long' });

  try {
    await setDoc(inboxRef, {
      type: 'wrapped',
      userId,
      userName: userName || 'You',
      contentId: null,
      contentName: null,
      extra: { period: 'month', refDate: refDate.toISOString(), label },
      message: `🎬 Your ${monthName} Wrapped is here`,
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch {
    return; // didn't manage to write the doc — don't flag or push, try again next launch
  }
  AsyncStorage.setItem(flagKey, '1').catch(() => {});

  // Push to this device's own token, saved onto the profile doc by
  // registerForPushNotificationsAsync at sign-in.
  const profileSnap = await getDoc(doc(db, 'users', userId)).catch(() => null);
  const token = profileSnap?.exists() ? profileSnap.data()?.pushToken : null;
  if (token) {
    sendPushNotifications([token], {
      title: `🎬 Your ${monthName} Wrapped is here`,
      body: 'See what your month looked like on Cinewood.',
      data: { type: 'wrapped', period: 'month', refDate: refDate.toISOString() },
    }).catch(() => {});
  }
}
