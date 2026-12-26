import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';
import {
  DEFAULT_BADGE_THRESHOLDS, getEditableBadges, getCurrentBadgeThresholds,
  applyBadgeThresholdOverrides,
} from '../data/badges';

// Single doc, same shape/collection as the app-update config
// (appConfig/update) — that doc already works from the dev panel, so this
// rides the same Firestore rules without needing any rule changes.
const CONFIG_REF = () => doc(db, 'appConfig', 'badgeThresholds');

// Reads whatever the developer has saved (if anything) and applies it to
// the live BADGES catalog for this app session. Call once at startup —
// see RootNavigator.js. Never throws; a missing doc or a read error just
// means everyone keeps the shipped-with-the-app defaults, same as before
// this feature existed.
export async function applyLatestBadgeThresholds() {
  try {
    const snap = await getDoc(CONFIG_REF());
    if (!snap.exists()) return;
    const data = snap.data();
    applyBadgeThresholdOverrides(data?.overrides || null);
  } catch (e) {
    console.log('applyLatestBadgeThresholds error', e);
  }
}

// For the Dev Panel: the saved overrides doc, or {} if nothing's been
// customized yet.
export async function fetchSavedBadgeOverrides() {
  try {
    const snap = await getDoc(CONFIG_REF());
    return snap.exists() ? (snap.data()?.overrides || {}) : {};
  } catch (e) {
    console.log('fetchSavedBadgeOverrides error', e);
    return {};
  }
}

// Persists one badge's new threshold(s) — a number for a simple badge, or
// an array of per-level numbers (in level order) for a progressive one —
// merges into the existing overrides doc, and immediately applies it to
// this session's live BADGES catalog so the change is reflected right away
// without needing an app restart on this device. Every user's badges are
// re-checked against the new number the next time their own stats are
// evaluated (their next Profile visit, or their next rating) — this does
// not retroactively touch anyone's stored badge state itself.
export async function saveBadgeThreshold(badgeId, value) {
  const ref = CONFIG_REF();
  const snap = await getDoc(ref);
  const overrides = snap.exists() ? { ...(snap.data()?.overrides || {}) } : {};
  overrides[badgeId] = value;
  await setDoc(ref, { overrides, updatedAt: serverTimestamp() }, { merge: true });
  applyBadgeThresholdOverrides({ [badgeId]: value });
}

// Resets one badge back to its shipped-with-the-app default by removing it
// from the saved overrides doc, and immediately applies the default value
// to this session's live catalog.
export async function resetBadgeThreshold(badgeId) {
  const ref = CONFIG_REF();
  const snap = await getDoc(ref);
  const overrides = snap.exists() ? { ...(snap.data()?.overrides || {}) } : {};
  delete overrides[badgeId];
  await setDoc(ref, { overrides, updatedAt: serverTimestamp() }, { merge: true });
  applyBadgeThresholdOverrides({ [badgeId]: DEFAULT_BADGE_THRESHOLDS[badgeId] });
}

export { DEFAULT_BADGE_THRESHOLDS, getEditableBadges, getCurrentBadgeThresholds };
