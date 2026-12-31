import { collection, getDocs } from 'firebase/firestore';
import { sendPushNotifications } from './notifications';
import { doc, getDoc, setDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking } from 'react-native';
import { db } from './firebase';

const DISMISSED_KEY = 'cinewood_dismissed_version_code';

// Bump this manually every time you publish a new build to match the
// versionCode you enter in the developer panel for that release.
export const CURRENT_VERSION_CODE = 13;

export async function fetchLatestUpdate() {
  try {
    const ref = doc(db, 'appConfig', 'update');
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const data = snap.data();
    if (!data.active) return null;
    return data;
  } catch (e) {
    console.log('fetchLatestUpdate error', e);
    return null;
  }
}

// Same as fetchLatestUpdate but ignores the "active" flag, used by the
// developer panel so an inactive/draft update still loads into the form.
export async function fetchRawUpdateDoc() {
  try {
    const ref = doc(db, 'appConfig', 'update');
    const snap = await getDoc(ref);
    return snap.exists() ? snap.data() : null;
  } catch (e) {
    console.log('fetchRawUpdateDoc error', e);
    return null;
  }
}

// Publishing and editing are the same operation: this always writes to the
// single appConfig/update doc, so editing never creates a duplicate and
// recreating a deleted version number just works.
export async function publishUpdate(updateData) {
  const ref = doc(db, 'appConfig', 'update');
  await setDoc(
    ref,
    {
      ...updateData,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export async function deleteUpdateDoc() {
  const ref = doc(db, 'appConfig', 'update');
  await deleteDoc(ref);
}

export function isNewerVersion(update) {
  if (!update) return false;
  return Number(update.versionCode) > CURRENT_VERSION_CODE;
}

export async function getDismissedVersionCode() {
  const v = await AsyncStorage.getItem(DISMISSED_KEY);
  return v ? Number(v) : null;
}

export async function setDismissedVersionCode(versionCode) {
  return AsyncStorage.setItem(DISMISSED_KEY, String(versionCode));
}

export async function openApkUrl(url) {
  if (!url) return;
  const supported = await Linking.canOpenURL(url);
  if (supported) await Linking.openURL(url);
}
// Pushes "new version" to every saved device, once per version code. Editing
// the changelog or APK link of an already announced version stays silent.
// Returns how many devices it was sent to, or null if nothing needed sending.
export async function announceUpdate({ versionCode, apkUrl }) {
  const ref = doc(db, 'appConfig', 'update');
  const current = await getDoc(ref);
  if (current.data()?.notifiedVersionCode === versionCode) return null;

  const users = await getDocs(collection(db, 'users'));
  const tokens = [...new Set(users.docs.map((d) => d.data().pushToken).filter(Boolean))];
  await sendPushNotifications(tokens, {
    title: 'A new version of Cinewood is available 🎬',
    body: 'Tap to update.',
    data: { type: 'update', url: apkUrl },
  });
  await setDoc(ref, { notifiedVersionCode: versionCode }, { merge: true });
  return tokens.length;
}
