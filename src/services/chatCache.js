import AsyncStorage from '@react-native-async-storage/async-storage';

// Cache-then-listen, not cache-instead-of-listen: every read here is a
// synchronous-feeling "show something now" step, and the live Firestore
// listener (already set up separately in ChatScreen/ChatsListScreen)
// remains the actual source of truth — it overwrites whatever was shown
// from cache within the same render pass once it resolves, and re-writes
// the cache on every update so the next open is fast too. Nothing here
// skips a network read; it only removes the blank/spinner gap before one
// resolves.

const CHAT_LIST_KEY_PREFIX = 'chat_cache_list_';
const CHAT_MESSAGES_KEY_PREFIX = 'chat_cache_messages_';
// Caching the full live window is enough — it's what's on screen the
// instant the chat opens; loadOlderMessages (unbounded, one-shot,
// deliberately not cached — see services/db.js) fills in the rest as the
// user scrolls, same as today.
const MAX_CACHED_MESSAGES = 30;

// Firestore Timestamp objects (createdAt, updatedAt, lastRead.{uid}, etc.)
// don't survive JSON.stringify/parse with their .toDate() method intact —
// and both screens' rendering code (tsMillis, timeAgo, several inline
// `?.toDate?.()` calls) depends on that method existing. Rather than
// special-case every field name that might hold one, walk the whole
// object: replace real Timestamps with a plain marker on write, and
// reconstruct a Timestamp-shaped stand-in (still has .toDate()) on read.
function replaceTimestamps(value) {
  if (value && typeof value.toDate === 'function') {
    return { __ts: true, ms: value.toDate().getTime() };
  }
  if (Array.isArray(value)) return value.map(replaceTimestamps);
  if (value && typeof value === 'object') {
    const out = {};
    for (const k of Object.keys(value)) out[k] = replaceTimestamps(value[k]);
    return out;
  }
  return value;
}

function reviveTimestamps(value) {
  if (value && typeof value === 'object' && value.__ts) {
    const ms = value.ms;
    return { toDate: () => new Date(ms), seconds: Math.floor(ms / 1000), nanoseconds: 0 };
  }
  if (Array.isArray(value)) return value.map(reviveTimestamps);
  if (value && typeof value === 'object') {
    const out = {};
    for (const k of Object.keys(value)) out[k] = reviveTimestamps(value[k]);
    return out;
  }
  return value;
}

export async function getCachedChatList(userId) {
  try {
    const raw = await AsyncStorage.getItem(CHAT_LIST_KEY_PREFIX + userId);
    return raw ? reviveTimestamps(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function setCachedChatList(userId, chats) {
  // Fire-and-forget — a cache write failing should never block or throw
  // into the caller's render path.
  try {
    AsyncStorage.setItem(CHAT_LIST_KEY_PREFIX + userId, JSON.stringify(replaceTimestamps(chats))).catch(() => {});
  } catch {}
}

export async function getCachedMessages(chatId) {
  try {
    const raw = await AsyncStorage.getItem(CHAT_MESSAGES_KEY_PREFIX + chatId);
    return raw ? reviveTimestamps(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function setCachedMessages(chatId, messages) {
  const trimmed = messages.length > MAX_CACHED_MESSAGES ? messages.slice(-MAX_CACHED_MESSAGES) : messages;
  try {
    AsyncStorage.setItem(CHAT_MESSAGES_KEY_PREFIX + chatId, JSON.stringify(replaceTimestamps(trimmed))).catch(() => {});
  } catch {}
}

// Clearing a chat (either "delete for everyone" or the per-user "delete
// conversation" — see clearChat/clearChatForUser in services/db.js)
// deletes/hides the messages on the server, but neither of those ever
// touched this cache. Reopening the chat afterward would hydrate from
// this stale cache first — the old messages flashing on screen for a
// beat before the live listener corrects it back to empty — which is
// exactly the bug this fixes. Call this alongside clearChat/
// clearChatForUser, not instead of them.
export function clearCachedMessages(chatId) {
  try {
    AsyncStorage.removeItem(CHAT_MESSAGES_KEY_PREFIX + chatId).catch(() => {});
  } catch {}
}

