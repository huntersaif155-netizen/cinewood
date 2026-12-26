import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { auth } from './firebase';

// Firebase's JS SDK only ever holds ONE active session at a time — there is
// no true concurrent multi-account support like the native iOS/Android SDKs
// have. Faking that with multiple Firebase app instances would mean every
// screen in this app (15+ files) that does `import { auth } from
// '../services/firebase'` would need to become account-aware, which is a
// much bigger refactor than this feature justifies.
//
// So "switch account without logging out" here means: remember the accounts
// you've signed into on this device, and switching is a fast, one-tap
// re-authentication instead of retyping an email/password. Passwords are
// never stored in plain AsyncStorage — they go in SecureStore, which is
// backed by the OS keychain (iOS) / Keystore (Android), encrypted at rest.
// Google-signed-in accounts are remembered too, just without a password —
// switching to one re-opens the Google picker (which Google itself already
// remembers), since there's no password to cache for OAuth.

const ACCOUNTS_INDEX_KEY = 'cinewood_saved_accounts';
const SECURE_PASSWORD_KEY = (uid) => `cinewood_pw_${uid}`;

export async function getSavedAccounts() {
  const raw = await AsyncStorage.getItem(ACCOUNTS_INDEX_KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

async function writeAccountsIndex(accounts) {
  await AsyncStorage.setItem(ACCOUNTS_INDEX_KEY, JSON.stringify(accounts));
}

// Call this after ANY successful sign-in (password or Google) to add/update
// this account's entry in the switcher list. `password` is optional — only
// pass it for email/password sign-ins, right after they succeed, since
// that's the only place the plaintext password is briefly available.
export async function rememberAccount({ uid, email, name, photoURL, authType, password }) {
  if (!uid) return;
  const accounts = await getSavedAccounts();
  const next = accounts.filter((a) => a.uid !== uid);
  next.unshift({ uid, email: email || null, name: name || 'Someone', photoURL: photoURL || null, authType });
  await writeAccountsIndex(next);

  if (authType === 'password' && password) {
    await SecureStore.setItemAsync(SECURE_PASSWORD_KEY(uid), password);
  }
}

export async function forgetAccount(uid) {
  const accounts = await getSavedAccounts();
  await writeAccountsIndex(accounts.filter((a) => a.uid !== uid));
  await SecureStore.deleteItemAsync(SECURE_PASSWORD_KEY(uid)).catch(() => {});
}

// Returns { ok: true } on success, or { ok: false, needsGoogle: true } if
// this account needs the Google picker instead (caller should trigger it),
// or { ok: false, error } if the stored password no longer works (e.g. the
// user changed their password elsewhere) — in that case, forget the account
// so it doesn't keep failing silently, and let the caller fall back to the
// normal login screen.
export async function switchToAccount(uid) {
  const accounts = await getSavedAccounts();
  const target = accounts.find((a) => a.uid === uid);
  if (!target) return { ok: false, error: 'Account not found on this device.' };

  if (target.authType === 'google') {
    return { ok: false, needsGoogle: true, email: target.email };
  }

  const password = await SecureStore.getItemAsync(SECURE_PASSWORD_KEY(uid));
  if (!password) return { ok: false, error: 'Saved sign-in expired — please log in again.' };

  try {
    // Deliberately no signOut() here. Firebase's JS SDK replaces the active
    // session in place when you sign into a different account — it fires
    // onAuthStateChanged once with the new user, with no null in between.
    // Going through signOut() first used to force a null tick, which made
    // RootNavigator briefly show the Login screen and fully tear down/
    // rebuild the tab navigator on every switch (occasionally leaving it
    // restored to whatever screen was open, instead of a clean Home tab).
    await signInWithEmailAndPassword(auth, target.email, password);
    return { ok: true };
  } catch (err) {
    if (err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential') {
      await forgetAccount(uid);
    }
    return { ok: false, error: 'Could not sign in — please log in again.' };
  }
}
