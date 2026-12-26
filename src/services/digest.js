import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getUnreadInboxCount, getIncomingFriendRequests } from './db';

// Individual push notifications (services/notifications.js) still fire for
// things that genuinely want an immediate ping — a friend request, a
// message. This is a separate, lower-urgency layer: once a day, if
// there's unread activity sitting around, one summary notification
// instead of the person needing to just remember to open the app.
//
// This is a LOCAL notification, not a server push — there's no backend
// job here to schedule it from, so it can only reflect what's true at the
// moment the app is open and this runs, not at the moment it actually
// fires that evening. A friend request that arrives at 5pm won't be in a
// digest already scheduled at 9am. That's a real limitation of doing this
// without a Cloud Function; a server-scheduled version would fix it, at
// the cost of needing actual backend infrastructure this project doesn't
// have set up.
const LAST_DIGEST_DATE_KEY = (uid) => `digest_last_sent_date_${uid}`;
const DIGEST_NOTIFICATION_ID_KEY = (uid) => `digest_notification_id_${uid}`;
const DIGEST_DELAY_HOURS = 6; // "later today" — not immediate, not tomorrow

function todayKey() {
  return new Date().toISOString().slice(0, 10); // YYYY-MM-DD, local-enough for a once-a-day gate
}

function buildDigestBody(unreadCount, friendRequestCount) {
  const parts = [];
  if (friendRequestCount > 0) parts.push(`${friendRequestCount} friend request${friendRequestCount === 1 ? '' : 's'}`);
  if (unreadCount > 0) parts.push(`${unreadCount} update${unreadCount === 1 ? '' : 's'}`);
  if (parts.length === 0) return null;
  return `You've got ${parts.join(' and ')} waiting on Cinewood.`;
}

// Call once per app session (see navigation/RootNavigator.js) — cheap to
// call repeatedly since the date-gate below makes every call after the
// first one a no-op for the rest of the day.
export async function scheduleDailyDigestIfDue(userId) {
  if (!userId) return;
  try {
    const lastSent = await AsyncStorage.getItem(LAST_DIGEST_DATE_KEY(userId));
    if (lastSent === todayKey()) return;

    const [unreadCount, friendRequests] = await Promise.all([
      getUnreadInboxCount(userId).catch(() => 0),
      getIncomingFriendRequests(userId).catch(() => []),
    ]);
    const body = buildDigestBody(unreadCount, friendRequests.length);
    if (!body) return; // nothing worth interrupting anyone for today

    // Replace, don't stack — if this somehow runs twice before the first
    // one fires, cancel the earlier one rather than sending two.
    const prevId = await AsyncStorage.getItem(DIGEST_NOTIFICATION_ID_KEY(userId));
    if (prevId) Notifications.cancelScheduledNotificationAsync(prevId).catch(() => {});

    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Cinewood',
        body,
        // Falls through to the Notifications screen — routeForNotification
        // in services/notifications.js already sends any unrecognized
        // type there as its safe default, so no new routing case is
        // needed for 'digest' specifically.
        data: { type: 'digest' },
      },
      trigger: { seconds: DIGEST_DELAY_HOURS * 3600 },
    });

    await AsyncStorage.setItem(DIGEST_NOTIFICATION_ID_KEY(userId), id);
    await AsyncStorage.setItem(LAST_DIGEST_DATE_KEY(userId), todayKey());
  } catch {
    // Best-effort — a digest that fails to schedule is a missed
    // convenience, not something worth surfacing to the person.
  }
}
