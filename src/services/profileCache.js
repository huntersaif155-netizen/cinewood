import { getUserProfile } from './db';
import { getPrivacySettings } from './privacy';

// Keeps profiles seen this session, so opening one again is instant.
const cache = new Map();

export const peekProfile = (uid) => cache.get(uid) || null;

export function rememberProfile(uid, data) {
  cache.set(uid, { ...cache.get(uid), ...data });
}

// Fetch the header details before the person even taps.
export function prefetchProfile(uid) {
  if (!uid || cache.has(uid)) return;
  cache.set(uid, {});
  Promise.all([getUserProfile(uid), getPrivacySettings(uid)])
    .then(([profile, privacy]) => rememberProfile(uid, { profile, privacy }))
    .catch(() => cache.delete(uid));
}
