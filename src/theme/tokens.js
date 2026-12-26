import { Platform } from 'react-native';
import { Easing } from 'react-native';

// ----------------------------------------------------------------------------
// Design tokens, the single source everything else should read spacing,
// radius, motion timing, and shadows from, instead of every screen
// inventing its own numbers (that's how ContentDetailScreen ended up with
// a private `radius`/`spacing` object nobody else used).
//
// Deliberately kept cheap: short durations, no blur, no heavy springs on
// static chrome. This app is judged on "does it feel fast and consistent",
// not "does it feel like a motion showcase", see the perf notes below.
// ----------------------------------------------------------------------------

// 8-point grid. Use these instead of arbitrary pixel values so spacing
// reads as intentional across screens.
export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  base: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
};

export const RADIUS = {
  sm: 10,
  md: 16,
  card: 18, // the actual most common container radius in the app, cards, sheets, modals, pill buttons. 13 different files independently typed the literal `18` for this before it had a name; RADIUS.md (16) and RADIUS.lg (20) existed but neither matched what people were actually reaching for.
  lg: 20,
  xl: 28,
  pill: 999,
};

// Every UI animation in the app should use one of these, see
// emil-design-eng's rule of thumb (button feedback 100-160ms, modals
// 200-500ms) trimmed down toward the fast end on purpose: on a mid-range
// Android device a 400ms modal reads as lag, not polish. Nothing here
// exceeds 260ms; if something needs to feel more special, do it with a
// bigger *visual* move (scale + fade together), not a longer duration.
export const DURATION = {
  press: 100,   // button/card press feedback
  fast: 150,    // small popovers, chips, badges
  base: 200,    // default, crossfades, sheets, screen chrome
  modal: 250,   // composer sheet, radial wheel backdrop
};

// Custom cubic-beziers, the built-in RN/CSS easings are too weak to feel
// intentional (see emil-design-eng). `standard` is the one to reach for by
// default; only use `easeInOut` for something that's visibly moving across
// the screen (not fading/scaling in place).
export const EASE = {
  standard: Easing.bezier(0.23, 1, 0.32, 1),   // strong ease-out, entrances, feedback
  inOut: Easing.bezier(0.77, 0, 0.175, 1),      // on-screen movement
};

// Tinted, soft shadow presets. Pass the current theme's colors so the
// shadow picks up the palette's primary hue instead of a flat gray smudge
// (a shadow under a card in the "Ocean" theme should read cool, not muddy).
//
// PERF NOTE: shadows (iOS) / elevation (Android) are real render cost.
// Reserve `card`/`float` for a handful of "hero" surfaces per screen (a
// search bar, a composer bar, a modal), never apply these inside a
// FlatList/ScrollView row that repeats many times (TrendingCarousel,
// LibraryRow, message bubbles, etc. intentionally have none).
export function shadow(colors, level = 'card') {
  const presets = {
    subtle: { shadowOpacity: 0.06, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
    card: { shadowOpacity: 0.1, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 4 },
    float: { shadowOpacity: 0.16, shadowRadius: 20, shadowOffset: { width: 0, height: 8 }, elevation: 8 },
  };
  const preset = presets[level] || presets.card;
  return {
    shadowColor: colors.primary,
    ...preset,
    // Android ignores shadowColor/Opacity/Radius entirely and only reads
    // `elevation`, nothing more to do here, just documenting why the
    // shadow* props above are a no-op on that platform.
  };
}

// Standard "press down slightly" feedback, same values everywhere so
// every tappable surface in the app responds identically.
export const PRESS_SCALE = Platform.select({ ios: 0.97, android: 0.96, default: 0.97 });

// ----------------------------------------------------------------------------
// Typography, named roles instead of ad-hoc fontFamily/fontSize pairs.
//
// Audit finding: the app already registers exactly 4 font files
// (Fredoka-Regular, Fredoka-SemiBold, Nunito-Regular as 'Nunito',
// Nunito-Bold) but no screen shares a scale, there are ~25 distinct raw
// fontSize values in use with zero naming, so nothing signals which text
// is a title vs. a caption except memorized pixel values.
//
// Role split follows the Cinewood design direction: Fredoka is for
// branding/expressive moments only (used SELECTIVELY), Nunito carries
// everything else, titles, body, metadata, buttons, forms.
// ----------------------------------------------------------------------------
export const TYPOGRAPHY = {
  // Fredoka, expressive, used sparingly (brand wordmark, Wrapped/
  // onboarding hero moments, empty-state personality beats). Never for
  // movie titles or UI chrome.
  display: { fontFamily: 'Fredoka-SemiBold', fontSize: 32, lineHeight: 38, letterSpacing: -0.3 },
  headingXL: { fontFamily: 'Fredoka-SemiBold', fontSize: 28, lineHeight: 34, letterSpacing: -0.3 }, // full-screen brand moments, login, signup, onboarding, "Explore" page title. Recurred independently across 6+ auth/onboarding screens.
  heading: { fontFamily: 'Fredoka-SemiBold', fontSize: 24, lineHeight: 30 },
  headingSmall: { fontFamily: 'Fredoka-SemiBold', fontSize: 20, lineHeight: 26 }, // modal/sheet titles, turned out to be the single most common Fredoka size in the app (badge, invite, rate, update-dialog headers)
  headingXS: { fontFamily: 'Fredoka-SemiBold', fontSize: 17, lineHeight: 22 }, // modal sub-headings, second most common Fredoka size (11 components independently landed on 17px)
  headingLight: { fontFamily: 'Fredoka-Regular', fontSize: 22, lineHeight: 28 }, // softer variant, secondary expressive header, not a competing brand moment

  // Nunito, the workhorse. Movie/show titles, section titles, body,
  // metadata, buttons, forms, navigation.
  title: { fontFamily: 'Nunito-Bold', fontSize: 18, lineHeight: 24 },        // content titles, section headers
  titleSmall: { fontFamily: 'Nunito-Bold', fontSize: 15, lineHeight: 20 },   // row/card titles
  body: { fontFamily: 'Nunito', fontSize: 15, lineHeight: 21 },
  bodyBold: { fontFamily: 'Nunito-Bold', fontSize: 15, lineHeight: 21 },
  bodySmall: { fontFamily: 'Nunito', fontSize: 14, lineHeight: 19 },         // second most common size in the app after 13/15, real tier, not a nudge
  bodySmallBold: { fontFamily: 'Nunito-Bold', fontSize: 14, lineHeight: 19 },
  caption: { fontFamily: 'Nunito', fontSize: 13, lineHeight: 18 },          // metadata, timestamps, secondary info
  captionBold: { fontFamily: 'Nunito-Bold', fontSize: 13, lineHeight: 18 },
  micro: { fontFamily: 'Nunito', fontSize: 11, lineHeight: 14 },            // smallest metadata (badge subtext, tight rows)
  tiny: { fontFamily: 'Nunito-Bold', fontSize: 10, lineHeight: 13 },        // notification counts, tiny numeric labels
  overline: { fontFamily: 'Nunito-Bold', fontSize: 11, lineHeight: 14, letterSpacing: 0.6, textTransform: 'uppercase' }, // section eyebrows, tags
  button: { fontFamily: 'Nunito-Bold', fontSize: 15, lineHeight: 20 },
};

// Shared layout rules for the redesign.
export const LAYOUT = {
  gutter: 20,      // horizontal screen margin
  sectionGap: 32,  // space between screen sections
  rowHeight: 56,   // minimum height of a list row
  touch: 44,       // minimum touch target
};

export const ICON = { size: 20, small: 16, stroke: 1.75 };
