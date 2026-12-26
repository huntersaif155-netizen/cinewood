import { doc, setDoc, increment, serverTimestamp, onSnapshot } from 'firebase/firestore';
import { AppState } from 'react-native';
import { db } from './firebase';
import { logOperation } from './usageLogger';

// ---------------------------------------------------------------------------
// Two things live here, both written to `users/{uid}.presence` and
// `users/{uid}.usageStats`:
//   1. presence.isOnline / presence.lastActiveAt — drives the green dot
//      next to someone's avatar in Friends / People on Cinewood.
//   2. usageStats.totalMinutes — a running total of time spent in the app.
//      This is NEVER shown to the person themselves or anyone else; it only
//      feeds the "most active first" ordering on People on Cinewood.
//
// "Online" is a heartbeat, not a clean on/off switch — a killed app never
// gets to fire a "going offline" write. So isPresenceOnline() below treats
// a stale isOnline:true (no heartbeat in the last few minutes) as offline,
// the same way WhatsApp-style presence works.
// ---------------------------------------------------------------------------

const HEARTBEAT_MS = 60 * 1000;
export const ONLINE_THRESHOLD_MS = 3 * 60 * 1000;

let heartbeatTimer = null;
let appStateSub = null;

async function writePresence(userId, isOnline, addMinute) {
  try {
    const data = { presence: { isOnline, lastActiveAt: serverTimestamp() } };
    if (addMinute) data.usageStats = { totalMinutes: increment(1) };
    await setDoc(doc(db, 'users', userId), data, { merge: true });
    logOperation('write', 'users', userId);
  } catch {
    // Best-effort — presence is a nice-to-have, never worth surfacing an error for.
  }
}

// Call once after login. Returns a cleanup function — call it on logout or
// when the app root unmounts.
export function startPresenceTracking(userId) {
  if (!userId) return () => {};

  writePresence(userId, true, false);
  heartbeatTimer = setInterval(() => writePresence(userId, true, true), HEARTBEAT_MS);

  appStateSub = AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      writePresence(userId, true, false);
      if (!heartbeatTimer) heartbeatTimer = setInterval(() => writePresence(userId, true, true), HEARTBEAT_MS);
    } else {
      writePresence(userId, false, false);
      if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
    }
  });

  return () => {
    if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
    if (appStateSub) { appStateSub.remove(); appStateSub = null; }
    writePresence(userId, false, false);
  };
}

// Given a user's stored `presence` field, is this person online RIGHT NOW?
export function isPresenceOnline(presence) {
  if (!presence?.isOnline) return false;
  const lastActive = presence.lastActiveAt?.toDate
    ? presence.lastActiveAt.toDate()
    : presence.lastActiveAt?.seconds
      ? new Date(presence.lastActiveAt.seconds * 1000)
      : null;
  if (!lastActive) return false;
  return Date.now() - lastActive.getTime() < ONLINE_THRESHOLD_MS;
}

// "Active now" / "Active 5m ago" / "Active 3h ago" — the label
// ChatScreen's header and PublicProfileScreen build off presence.
// lastActiveAt directly, not off isPresenceOnline's boolean — someone who
// went offline 2 minutes ago is still "online" by the threshold above,
// but showing an exact, still-true "Active 2m ago" reads better there
// than a stale "Active now" would once they're not really active anymore.
export function presenceActiveLabel(presence) {
  const lastActive = presence?.lastActiveAt?.toDate
    ? presence.lastActiveAt.toDate()
    : presence?.lastActiveAt?.seconds
      ? new Date(presence.lastActiveAt.seconds * 1000)
      : null;
  if (!lastActive) return null;
  const diffMs = Date.now() - lastActive.getTime();
  if (diffMs < 60 * 1000) return 'Active now';
  const mins = Math.floor(diffMs / 60000);
  if (mins < 60) return `Active ${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Active ${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `Active ${days}d ago`;
  return null; // beyond a week, "active" stops being a meaningful claim
}

// Live presence for one specific person — for ChatScreen's header, which
// wants the green dot and "Active..." label to update in real time while
// the conversation is open, not just reflect whatever was true the
// moment the screen was opened. Returns an unsubscribe function.
export function listenToUserPresence(userId, callback) {
  if (!userId) return () => {};
  const unsub = onSnapshot(doc(db, 'users', userId), (snap) => {
    callback(snap.exists() ? snap.data()?.presence || null : null);
  }, () => {
    // Permission-denied during sign-out/account-switch races is expected
    // and not worth surfacing — same reasoning as this app's other
    // Firestore listeners.
  });
  return unsub;
}
