import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';

// Plain Firestore writes (setDoc/updateDoc/deleteDoc — e.g. addToWatchlist)
// already buffer in memory and retry on their own once the SDK regains a
// connection, as long as the app process stays alive. `runTransaction`
// writes don't get that for free — a transaction needs a live round trip
// to read-then-write, so offline it fails immediately instead of queuing.
// addRating/editRating are both transactions, which is exactly the "rating
// made on the subway" case OfflineBanner warns about. This module is a
// small durable queue for that gap: entries survive an app restart (via
// AsyncStorage) and get replayed automatically the moment NetInfo reports
// a connection again.
const QUEUE_KEY = 'cinewood_pending_writes';

async function readQueue() {
  const raw = await AsyncStorage.getItem(QUEUE_KEY);
  return raw ? JSON.parse(raw) : [];
}

async function writeQueue(queue) {
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
}

export async function enqueuePendingWrite(entry) {
  const queue = await readQueue();
  queue.push({ ...entry, queuedAt: Date.now() });
  await writeQueue(queue);
}

export async function getPendingWrites() {
  return readQueue();
}

async function removePendingWrite(queuedAt) {
  const queue = await readQueue();
  await writeQueue(queue.filter((e) => e.queuedAt !== queuedAt));
}

// handlers: { [entry.type]: async (payload) => {} } — e.g.
// { addRating: (p) => addRating(p), editRating: (p) => editRating(p.contentId, p.ratingId, p.updates) }
export async function flushPendingWrites(handlers) {
  const queue = await readQueue();
  for (const entry of queue) {
    const handler = handlers[entry.type];
    if (!handler) continue;
    try {
      await handler(entry.payload);
      await removePendingWrite(entry.queuedAt);
    } catch {
      // Still failing — either still offline or a real error. Leave it
      // queued; the next reconnect (or app open) will try again rather
      // than silently dropping the user's rating.
    }
  }
}

let autoFlushStarted = false;
// Call once at app startup (e.g. in RootNavigator) with the same handlers
// map. Flushes immediately (covers "app opened while a stale queue exists")
// and again on every reconnect.
export function startQueueAutoFlush(handlers) {
  if (autoFlushStarted) return;
  autoFlushStarted = true;
  flushPendingWrites(handlers).catch(() => {});
  NetInfo.addEventListener((state) => {
    const online = state.isConnected !== false && state.isInternetReachable !== false;
    if (online) flushPendingWrites(handlers).catch(() => {});
  });
}
