import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { logOperation } from './usageLogger';

// ---------------------------------------------------------------------------
// Every visibility-controllable piece of a profile, plus the three levels
// each one can be set to. Stored as a single `privacy` map on the user's
// own doc (users/{uid}.privacy.<field>) so reading someone's privacy rules
// costs the same one read as reading their profile.
// ---------------------------------------------------------------------------

export const PRIVACY_FIELDS = [
  { key: 'account', label: 'My account', hint: "Whether people can see your profile at all." },
  { key: 'ratings', label: 'My ratings' },
  { key: 'watchlist', label: 'My watchlist' },
  { key: 'ratingDistribution', label: 'Rating distribution' },
  { key: 'hoursWatched', label: 'Hours watched' },
  { key: 'friendsCount', label: 'Friends count' },
  { key: 'compatibility', label: 'Taste compatibility' },
  { key: 'taste', label: 'Top genres / taste' },
  { key: 'badges', label: 'My badges' },
];

export const PRIVACY_OPTIONS = [
  { key: 'everyone', label: 'Everyone' },
  { key: 'friends', label: 'Friends' },
  { key: 'private', label: 'No one' },
];

const DEFAULT_PRIVACY = PRIVACY_FIELDS.reduce((acc, f) => {
  acc[f.key] = 'everyone'; // nothing changes for existing accounts until they touch this screen
  return acc;
}, {});

export function getDefaultPrivacy() {
  return { ...DEFAULT_PRIVACY };
}

export async function getPrivacySettings(userId) {
  const snap = await getDoc(doc(db, 'users', userId));
  logOperation('read', 'users', userId);
  const stored = snap.exists() ? snap.data().privacy : null;
  return { ...DEFAULT_PRIVACY, ...(stored || {}) };
}

// `updates` can be partial (e.g. just { ratings: 'friends' }) — merge:true
// on setDoc deep-merges nested maps, so untouched fields are left alone.
export async function updatePrivacySettings(userId, updates) {
  await setDoc(doc(db, 'users', userId), { privacy: updates }, { merge: true });
  logOperation('write', 'users', userId);
}

// The one function every screen should call before showing someone else's
// data. Always true for your own profile. `privacy` is the TARGET's
// privacy map (from getPrivacySettings(targetUid)), `isFriend` is whether
// the viewer and target are friends.
export function canView({ viewerUid, targetUid, isFriend, privacy, field }) {
  if (viewerUid && viewerUid === targetUid) return true;
  const setting = (privacy && privacy[field]) || 'everyone';
  if (setting === 'everyone') return true;
  if (setting === 'friends') return !!isFriend;
  return false; // 'private'
}
