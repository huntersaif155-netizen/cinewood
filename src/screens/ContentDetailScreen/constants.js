import { Dimensions } from 'react-native';
import { SPACING, RADIUS, TYPOGRAPHY } from '../../theme/tokens';

// Layout tokens — aliased to the shared design tokens (src/theme/tokens.js)
// so this screen's card/spacing values stay in lockstep with the rest of
// the app instead of drifting on their own. Kept as local names since
// they're used in hundreds of places across this folder.
export const spacing = { xs: SPACING.xs, sm: SPACING.sm, md: SPACING.base, lg: SPACING.lg, xl: SPACING.xl };
export const radius = { sm: RADIUS.sm, md: RADIUS.md, lg: RADIUS.lg, xl: RADIUS.xl, pill: RADIUS.pill };

export const { width: LIGHTBOX_WIDTH, height: LIGHTBOX_HEIGHT } = Dimensions.get('window');

// Relative time for a rating's createdAt (a Firestore Timestamp) — "2h ago"
// / "5d ago" for the first week, then a plain date after that. Kept here
// rather than duplicated in both ReviewCard and index.js's "your rating"
// card, which both need it. This is also the groundwork for a later
// "who rated it first" friend comparison (same createdAt, just compared
// against a friend's instead of formatted for display) — not built yet,
// this is only the display piece.
export function formatRatingTimeAgo(timestamp) {
  const date = timestamp?.toDate ? timestamp.toDate() : (timestamp instanceof Date ? timestamp : null);
  if (!date) return null;
  const diffMs = Date.now() - date.getTime();
  const diffDays = diffMs / (1000 * 60 * 60 * 24);
  if (diffDays >= 7) {
    const sameYear = date.getFullYear() === new Date().getFullYear();
    return date.toLocaleDateString(undefined, sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
  }
  const diffSec = diffMs / 1000;
  if (diffSec < 60) return 'just now';
  const diffMin = diffSec / 60;
  if (diffMin < 60) return `${Math.floor(diffMin)}m ago`;
  const diffHr = diffMin / 60;
  if (diffHr < 24) return `${Math.floor(diffHr)}h ago`;
  return `${Math.floor(diffDays)}d ago`;
}

// Theme-aware type scale — sourced from the shared TYPOGRAPHY tokens instead
// of its own hardcoded values, so this screen can't drift from the rest of
// the app. h2 is Nunito-Bold via TYPOGRAPHY.title, matching every other
// section header in the app (Fredoka stays reserved for actual hero
// moments — see the heroTitle style — not ordinary headers like this one).
export function getTypography(colors) {
  return {
    h1: { ...TYPOGRAPHY.heading, color: colors.text },
    h2: { ...TYPOGRAPHY.title, color: colors.text },
    body: { ...TYPOGRAPHY.body, color: colors.text },
    caption: { ...TYPOGRAPHY.caption, color: colors.textSecondary },
  };
}
