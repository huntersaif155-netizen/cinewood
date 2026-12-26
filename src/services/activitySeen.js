import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'cinewood_last_seen_activity_ts';
let listeners = [];

export async function getLastSeenActivity() {
  const v = await AsyncStorage.getItem(KEY);
  return v ? Number(v) : 0;
}

// Call this when the user actually views their activity/notifications feed.
export async function markActivitySeen() {
  const now = Date.now();
  await AsyncStorage.setItem(KEY, String(now));
  listeners.forEach((cb) => cb(now));
  return now;
}

// Lets the tab bar react immediately (no need to re-read storage/poll).
export function subscribeActivitySeen(cb) {
  listeners.push(cb);
  return () => { listeners = listeners.filter((l) => l !== cb); };
}