import { Platform, Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from './firebase';

// Which chat (if any) the user currently has open on THIS device, kept as
// a plain in-memory value rather than read from Firestore, set/cleared
// synchronously by ChatScreen on focus/blur (see setForegroundActiveChatId
// below), so there's no network round trip in the way. notifyChatMembers
// (services/db.js) already skips sending a push to someone whose Firestore
// activeChatId matches the chat, but that's a read on the SENDER's device
// and can only be as fresh as the recipient's last activeChatId write,
// there's an unavoidable window right as a chat opens/closes where it can
// lag. This is the second, local layer: even if a push slips through for
// the chat the user is already looking at, it's suppressed right here
// instead of popping an alert over the conversation they're already in.
let foregroundActiveChatId = null;
export function setForegroundActiveChatId(chatId) {
  foregroundActiveChatId = chatId || null;
}

// Foreground behavior, show a banner/sound even while the app is open,
// UNLESS the notification is about the chat currently on screen.
// (The in-app inbox/badge already updates live via Firestore listeners;
// this is just so a push still shows if the app happens to be foregrounded.)
Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const data = notification.request?.content?.data || {};
    const isForOpenChat = data.type === 'message' && !!data.chatId && data.chatId === foregroundActiveChatId;
    return {
      shouldShowBanner: !isForOpenChat,
      shouldShowList: !isForOpenChat,
      shouldPlaySound: !isForOpenChat,
      shouldSetBadge: false,
    };
  },
});

// Requests permission, grabs this device's Expo push token, and saves it on
// the user's profile doc so other clients can look it up to send them a
// push. Call once after sign-in. No-ops silently on simulators/emulators
// (they can't receive push) and if the user denies the permission prompt.
export async function registerForPushNotificationsAsync(userId) {
  if (!Device.isDevice) return null;

  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;
  if (existingStatus !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }
  if (finalStatus !== 'granted') return null;

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'default',
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }

  const projectId = Constants.expoConfig?.extra?.eas?.projectId;
  let token;
  try {
    ({ data: token } = await Notifications.getExpoPushTokenAsync({ projectId }));
  } catch (err) {
    console.warn('[push] could not get a token:', err?.message);
    return null; // e.g. no FCM credentials configured yet on Android, see setup notes
  }

  if (userId && token) {
    await updateDoc(doc(db, 'users', userId), {
      pushToken: token,
      pushTokenPlatform: Platform.OS,
    }).catch(() => {});
  }

  return token;
}

// Sends a push through Expo's push API to one or more Expo push tokens.
// Called client-side, right when the triggering action happens (new
// rating, new message, etc), no backend involved. Fire-and-forget:
// failures here should never block the Firestore write that triggered them.
export async function sendPushNotifications(tokens, { title, body, data } = {}) {
  const validTokens = [
    ...new Set((tokens || []).filter((t) => typeof t === 'string' && t.startsWith('ExponentPushToken'))),
  ];
  if (validTokens.length === 0) return;

  const messages = validTokens.map((to) => ({
    to,
    title,
    body,
    data: data || {},
    sound: 'default',
  }));

  // Expo's push endpoint accepts up to 100 messages per request.
  const CHUNK_SIZE = 100;
  for (let i = 0; i < messages.length; i += CHUNK_SIZE) {
    const chunk = messages.slice(i, i + CHUNK_SIZE);
    try {
      const res = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(chunk),
      });
      // Expo can accept the request and still reject a message, so log why.
      const result = await res.json();
      console.log('[push] Expo response:', JSON.stringify(result));
    } catch {
      // Best-effort, a friend's phone being offline shouldn't surface an
      // error to the person who triggered the notification.
    }
  }
}

// Same set NotificationsScreen's own resolveType/handlePress use for
// in-app taps (see screens/NotificationsScreen.js), kept in sync so a
// push tap and an in-app tap on the same activity land in the same
// place. list_* types store the list's id in `contentId` too (one field,
// reused, see logActivity in services/db.js), same as in-app.
const LIST_TYPES = new Set(['list_like', 'list_save', 'list_follow', 'list_new_item']);
const CONTENT_TYPES = new Set(['rated', 'added_content', 'recommendation']);

function routeForNotification(data) {
  if (data.type === 'message' && data.chatId) {
    return { screen: 'Chats', params: { screen: 'Chat', params: { chatId: data.chatId } } };
  }
  if (data.type === 'update') {
    return { screen: 'Profile', params: { screen: 'AppUpdates', initial: false } };
  }
  if (data.type === 'wrapped') {
    // Deep-links straight into the Wrapped it announced (the previous
    // month, by construction, see checkAndAnnounceMonthlyWrapped in
    // services/wrapped.js) rather than the Notifications list, whether
    // the app was closed, backgrounded, or already open.
    return {
      screen: 'Home',
      params: { screen: 'Wrapped', params: { period: data.period || 'month', refDate: data.refDate, checkExpiry: true } },
    };
  }
  if (data.type && LIST_TYPES.has(data.type) && data.contentId) {
    return { screen: 'Home', params: { screen: 'ListDetail', params: { listId: data.contentId } } };
  }
  if (data.type && CONTENT_TYPES.has(data.type) && data.contentId) {
    return { screen: 'Home', params: { screen: 'ContentDetail', params: { contentId: data.contentId } } };
  }
  if (data.type === 'friend_request' || data.type === 'friend_accept') {
    return { screen: 'Home', params: { screen: 'Notifications' } };
  }
  // No specific destination (or an older push missing contentId),
  // the inbox is always a safe, relevant landing spot.
  return { screen: 'Home', params: { screen: 'Notifications' } };
}

function navigateToNotification(navigationRef, data) {
  const route = routeForNotification(data);
  console.log('[notifications] navigating from notification response', {
    route,
    data,
    currentRoute: navigationRef.current?.getCurrentRoute?.()?.name,
  });
  navigationRef.current.navigate(route.screen, route.params);
}

// Wires up what happens when the user taps a delivered notification.
// Call once near the top of the app with a ref to the NavigationContainer.
// Returns an unsubscribe function.
// An update push opens the download link itself. The id is remembered so a
// later ordinary launch never reopens the link.
async function openUpdateLink(response) {
  const data = response?.notification?.request?.content?.data;
  if (data?.type !== 'update' || !/^https?:\/\//i.test(data.url || '')) return false;
  const id = String(response.notification.request.identifier);
  try {
    if ((await AsyncStorage.getItem('openedUpdatePush')) === id) return true;
    await AsyncStorage.setItem('openedUpdatePush', id);
    await Linking.openURL(data.url);
  } catch (err) {
    console.warn('[notifications] could not open the update link:', err?.message);
  }
  return true;
}

export function attachNotificationResponseHandler(navigationRef) {
  console.log('[notifications] attachNotificationResponseHandler called');
  const handledResponseKeys = new Set();

  const clearNativeLastResponse = async (reason) => {
    if (typeof Notifications.clearLastNotificationResponseAsync !== 'function') {
      console.warn('[notifications] native clearLastNotificationResponseAsync is unavailable', { reason });
      return;
    }

    try {
      await Notifications.clearLastNotificationResponseAsync();
      console.log('[notifications] native last response cleared', { reason });
    } catch (error) {
      console.error('[notifications] failed to clear native last response', {
        reason,
        message: error?.message || String(error),
      });
    }
  };

  const respond = (response, source = 'unknown') => {
    const data = response?.notification?.request?.content?.data || {};
    const responseId = response?.notification?.request?.identifier;
    const responseKey = responseId;
    const route = routeForNotification(data);

    if (responseKey && handledResponseKeys.has(responseKey)) {
      console.log('[notifications] duplicate response ignored in memory', {
        source,
        responseId,
      });
      return;
    }
    if (responseKey) handledResponseKeys.add(responseKey);

    console.log('[notifications] respond invoked', {
      source,
      responseId,
      data,
      route,
      isReady: navigationRef.isReady(),
      mountedRouteNames: navigationRef.current?.getRootState?.()?.routeNames,
    });

    // A live response means the user tapped a notification while the app was
    // already running or returning from the background. Wait for the
    // navigation tree if necessary before routing it.
    if (navigationRef.current && navigationRef.isReady()) {
      console.log('[notifications] navigating immediately', { source, route });
      navigateToNotification(navigationRef, data);
      return;
    }
    console.log('[notifications] navigation queued until ready', { source, route });
    let attempts = 0;
    const interval = setInterval(() => {
      attempts += 1;
      if (navigationRef.current && navigationRef.isReady()) {
        clearInterval(interval);
        console.log('[notifications] queued navigation now firing', { source, attempts, route });
        navigateToNotification(navigationRef, data);
      } else if (attempts > 50) {
        clearInterval(interval);
        console.warn('[notifications] queued navigation abandoned after timeout', { source, route });
      }
    }, 100);
  };

  // App was backgrounded or already running when the notification was
  // tapped.
  const sub = Notifications.addNotificationResponseReceivedListener((response) => {
    console.log('[notifications] live response listener fired', {
      responseId: response?.notification?.request?.identifier,
    });
    openUpdateLink(response).then((opened) => { if (!opened) respond(response, 'live-listener'); });
    clearNativeLastResponse('live-listener');
  });
  console.log('[notifications] live response listener attached');

  // Do not navigate from getLastNotificationResponseAsync() on launch.
  // Expo exposes the most recent response, not a reliable "the app icon was
  // opened vs. the notification launched the app" intent. Replaying that
  // historical response is what made ordinary app launches open Activity.
  // The bell remains the explicit Activity entry point; live response events
  // still handle notification taps while the app is already running.
  console.log('[notifications] checking for historical cold-start response');
  Notifications.getLastNotificationResponseAsync().then(async (response) => {
    if (!response) {
      console.log('[notifications] cold-start response resolved: none');
      return;
    }

    const responseId = response.notification?.request?.identifier;
    console.log('[notifications] cold-start response resolved', {
      responseId,
      data: response.notification?.request?.content?.data || {},
    });
    await openUpdateLink(response); // tapped while the app was closed
    console.log('[notifications] historical cold-start response ignored; preserving Home as default');
    await clearNativeLastResponse('ignored-historical-cold-response');
  }).catch((error) => {
    console.error('[notifications] getLastNotificationResponseAsync failed', {
      message: error?.message || String(error),
    });
  });

  return () => {
    console.log('[notifications] detaching response handler');
    sub.remove();
  };
}
