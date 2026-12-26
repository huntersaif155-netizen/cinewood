// Update this whenever you send out a new EAS internal-distribution build
// link via email. This is the ONLY thing that needs to change when a new
// build goes out — everything that shares an invite link reads from here.
//
// Once Cinewood is on the App Store / Play Store, swap this for the store
// listing link(s) instead.
import { fetchLatestUpdate } from '../services/updateService';

// Fallback ONLY — used if the appConfig/update Firestore doc (the same one
// the "new update available" dialog and the dev-email links read from) has
// no active entry or the fetch fails for some reason. Keep this in sync
// with whatever the current build link actually is, but it should rarely
// be hit — apkUrl on that doc is the real source of truth now.
const FALLBACK_INSTALL_LINK = 'https://expo.dev/accounts/saifullah99/projects/cinema-app/builds/latest';

// The link doesn't carry the inviter through the install (see the
// long comment in InvitePromptModal.js for why — short version: deferred
// deep linking needs infrastructure this app doesn't have yet). The `?ref=`
// param is still attached for two reasons: it's harmless, and it's handy if
// the invitee looks at the link later and remembers who sent it, since the
// "who invited you" prompt after signup asks them to search by username
// anyway.
//
// This is now async because the link itself (apkUrl) lives in Firestore,
// not a hardcoded constant — it's the exact same value already used for
// the "new update available" dialog and the links sent in dev emails, so
// invite links always point at whatever build is currently active without
// anyone needing to remember to update a second place.
export async function getReferralLink(username) {
  let base = FALLBACK_INSTALL_LINK;
  try {
    const update = await fetchLatestUpdate();
    if (update?.apkUrl) base = update.apkUrl;
  } catch {
    // fall through to FALLBACK_INSTALL_LINK
  }
  const clean = (username || '').trim();
  if (!clean) return base;
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}ref=${encodeURIComponent(clean)}`;
}

// Set at signup (SignupScreen.js), cleared the moment the "who invited you"
// prompt is shown/dismissed (RootNavigator.js) — separate from
// JUST_SIGNED_UP_KEY on purpose so the two "show once after signup" flows
// (welcome popup, invite prompt) can't race over who gets to consume the
// same flag.
export const INVITE_PROMPT_PENDING_KEY = (uid) => `cinewood_invite_prompt_pending_${uid}`;

