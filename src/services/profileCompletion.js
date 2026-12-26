// Shared between the post-signup welcome popup and the Profile screen's
// completion card, so both agree on the same milestones:
//   Account created  -> 70%
//   Profile picture  -> +15%
//   Bio              -> +15%
export function computeProfileCompletion({ hasPhoto, hasBio }) {
  let percent = 70;
  const remaining = [];

  if (hasPhoto) percent += 15;
  else remaining.push('Add a profile picture');

  if (hasBio) percent += 15;
  else remaining.push('Write a short bio');

  return { percent, remaining, isComplete: percent >= 100 };
}

export const JUST_SIGNED_UP_KEY = (uid) => `cinewood_just_signed_up_${uid}`;
export const PROFILE_CELEBRATED_KEY = (uid) => `cinewood_profile_celebrated_${uid}`;
// Once a bio has ever been saved for this account (on this device), the
// "Write a short bio" nudge is retired for good — even if a later profile
// fetch is briefly stale — so it doesn't come back after relaunch/switch.
export const BIO_SET_KEY = (uid) => `cinewood_bio_set_${uid}`;
