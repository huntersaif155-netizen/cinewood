import React, { useEffect } from 'react';
import { View, Animated, StyleSheet, Dimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useThemeColors } from '../theme/palette';
import { RADIUS, SPACING } from '../theme/tokens';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const spacing = { xs: 4, sm: 8, md: 16, lg: 24 };
const radius = { sm: 10, md: 16, pill: 999 };
const SHIMMER_WIDTH = SCREEN_WIDTH * 1.4;

// Hero image height — was hardcoded separately as `280` in both this file
// and ContentDetailScreen.js's own styles, with nothing enforcing they
// stayed equal. Exported so ContentDetailScreen imports the same number
// instead of keeping its own copy — one source of truth for the one
// measurement where a mismatch would actually be visible (the skeleton's
// hero not being the same height as the real hero it's standing in for).
export const HERO_HEIGHT = 280;

// Shared shimmer clock — every Block on screen, whether it's part of the
// full-page skeleton below or a standalone SkeletonBlock dropped into the
// real screen for a single still-loading section, reads off this one
// Animated.Value/loop instead of each mounting its own. Previously each
// instance ran its own independent Animated.loop, so when several sections
// were loading at once (common here — score card + cast + gallery can all
// be showing a skeleton simultaneously) their highlight sweeps visibly
// drifted out of sync with each other instead of reading as one coherent
// loading surface. Ref-counted so the loop actually stops (rather than
// ticking forever in the background) once nothing on screen needs it.
let sharedShimmerX = null;
let sharedShimmerLoop = null;
let sharedShimmerRefCount = 0;
function useSharedShimmer() {
  if (!sharedShimmerX) sharedShimmerX = new Animated.Value(-SHIMMER_WIDTH);
  useEffect(() => {
    if (sharedShimmerRefCount === 0) {
      sharedShimmerLoop = Animated.loop(
        Animated.timing(sharedShimmerX, { toValue: SHIMMER_WIDTH, duration: 1200, useNativeDriver: true })
      );
      sharedShimmerLoop.start();
    }
    sharedShimmerRefCount += 1;
    return () => {
      sharedShimmerRefCount -= 1;
      if (sharedShimmerRefCount === 0) {
        sharedShimmerLoop?.stop();
        sharedShimmerX?.setValue(-SHIMMER_WIDTH);
      }
    };
  }, []);
  return sharedShimmerX;
}

// A single placeholder block with a diagonal highlight sweeping across it.
// `shimmerX` is one shared driver (see below) so every block on screen
// catches the light at the same moment, reading as one coherent loading
// surface instead of a wall of independently-flickering shapes.
function Block({ style, shimmerX, colors }) {
  return (
    <View style={[{ backgroundColor: colors.surface, borderRadius: 8, overflow: 'hidden' }, style]}>
      <Animated.View
        style={[StyleSheet.absoluteFillObject, { transform: [{ translateX: shimmerX }] }]}
      >
        <LinearGradient
          colors={['transparent', `${colors.textSecondary}33`, 'transparent']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={{ width: SHIMMER_WIDTH, height: '100%' }}
        />
      </Animated.View>
    </View>
  );
}

// Standalone shimmer block — same visual as the full-page skeleton's
// Block, but self-contained (own shimmer loop) so it can be dropped into
// the real screen for a single section that's still loading, instead of
// blocking the whole page. Exported for ContentDetailScreen to use on the
// score cards / cast / gallery, which each resolve at different times now
// that the page no longer waits for every section before showing anything.
export function SkeletonBlock({ style }) {
  const colors = useThemeColors();
  const shimmerX = useSharedShimmer();
  return <Block style={style} shimmerX={shimmerX} colors={colors} />;
}

// Full-screen placeholder shown only while ContentDetailScreen is waiting
// on the initial Firestore doc (content + ratings) — the fast part. Once
// that resolves the real screen renders immediately; the slower TMDb
// enrichment call (cast, gallery, tagline, runtime, etc.) no longer blocks
// the whole page — those sections show their own SkeletonBlock above and
// reveal independently as tmdbDetails arrives. Mirrors the real screen's
// current section order and proportions 1:1 (hero with overlaid title +
// watchlist/recommend icon buttons + genre chips -> info pills -> tagline
// -> score cards -> rate button + "predict your rating" pill -> overview ->
// cast -> photos -> rating breakdown -> recommended titles -> reviews) so
// the page doesn't visibly "reflow" once real content swaps in -- same
// shapes, same positions, just placeholder vs. real. Worth re-checking
// against the real screen whenever its layout changes — a skeleton that's
// drifted from the actual UI is worse than a plain spinner, since it
// actively promises a layout that isn't what's about to load.
export default function ContentDetailSkeleton() {
  const colors = useThemeColors();
  const shimmerX = useSharedShimmer();

  const B = (style) => <Block style={style} shimmerX={shimmerX} colors={colors} />;

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      {/* Hero -- title/meta placeholders overlaid at the bottom of the image,
          same as the real gradient-scrimmed hero, not a separate block below it.
          Plus the two circular icon buttons (watchlist + recommend) that sit
          top-right on the real hero, and a small genre-chip row alongside the
          year, not just a single meta line. */}
      <View style={styles.heroWrap}>
        {B(styles.hero)}
        <View style={styles.heroIconBtn}>
          <View style={[styles.heroIconCircle, { backgroundColor: 'rgba(0,0,0,0.45)' }]} />
        </View>
        <View style={[styles.heroIconBtn, { right: 56 }]}>
          <View style={[styles.heroIconCircle, { backgroundColor: 'rgba(0,0,0,0.45)' }]} />
        </View>
        <View style={styles.heroBottom}>
          {B(styles.heroTitle)}
          <View style={styles.heroMetaRow}>
            {B(styles.heroYearPill)}
            {B(styles.heroGenrePill)}
            {B(styles.heroGenrePill)}
          </View>
        </View>
      </View>

      <View style={styles.body}>
        {/* Info pills */}
        <View style={styles.pillsRow}>
          {B(styles.pill)}
          {B(styles.pill)}
          {B([styles.pill, { width: 70 }])}
        </View>

        {/* Tagline */}
        {B(styles.tagline)}

        {/* Score row — reserves the real row's height so nothing jumps
            when the actual box(es) replace it, but deliberately doesn't
            look like a bordered "card" the way a real score box does —
            a plain shimmer bar reads as "still loading", not as "here is
            exactly one box", so it doesn't promise a count this phase
            can't know yet (see ContentDetailScreen.js's own score-row
            skeleton for the box that actually knows what it's waiting on). */}
        <View style={styles.scoresRow}>
          {B(styles.scorePlaceholder)}
        </View>

        {/* Rate button + the small "Predict your rating" pill underneath it */}
        {B(styles.rateButton)}
        <View style={{ alignItems: 'center' }}>
          {B(styles.predictPill)}
        </View>

        {/* Overview */}
        <View style={styles.section}>
          {B(styles.sectionLabel)}
          {B(styles.line)}
          {B(styles.line)}
          {B([styles.line, { width: '60%' }])}
        </View>

        {/* Cast row */}
        <View style={styles.section}>
          {B(styles.sectionLabel)}
          <View style={styles.castRow}>
            {[0, 1, 2, 3, 4].map((i) => (
              <View key={i} style={styles.castItem}>
                {B(styles.castAvatar)}
                {B(styles.castName)}
              </View>
            ))}
          </View>
        </View>

        {/* Photos */}
        <View style={styles.section}>
          {B(styles.sectionLabel)}
          <View style={styles.galleryRow}>
            {B(styles.galleryImage)}
            {B(styles.galleryImage)}
          </View>
        </View>

        {/* Rating breakdown */}
        <View style={styles.section}>
          {B(styles.sectionLabel)}
          <View style={[styles.histogramCard, { borderColor: colors.border }]}>
            <View style={styles.histogramBars}>
              {[18, 30, 46, 60, 78, 60, 40, 26, 16, 10].map((h, i) => (
                <View key={i} style={{ flex: 1, height: '100%', justifyContent: 'flex-end' }}>
                  {B({ height: `${h}%`, borderRadius: 4 })}
                </View>
              ))}
            </View>
          </View>
        </View>

        {/* Recommended titles */}
        <View style={styles.section}>
          {B(styles.sectionLabel)}
          <View style={styles.recRow}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={styles.recCard}>
                {B(styles.recPoster)}
                {B(styles.recName)}
              </View>
            ))}
          </View>
        </View>

        {/* Reviews */}
        <View style={styles.section}>
          {B([styles.sectionLabel, { width: 120 }])}
          <View style={styles.filterRow}>
            {B(styles.filterChip)}
            {B(styles.filterChip)}
          </View>
          {[0, 1].map((i) => (
            <View key={i} style={[styles.reviewCard, { borderColor: colors.border }]}>
              <View style={styles.reviewHeaderRow}>
                {B(styles.reviewName)}
                {B(styles.reviewBadge)}
              </View>
              {B([styles.line, { marginTop: spacing.sm }])}
              {B([styles.line, { width: '75%' }])}
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },

  heroWrap: { position: 'relative' },
  hero: { width: '100%', height: HERO_HEIGHT, borderRadius: 0 },
  heroIconBtn: { position: 'absolute', top: 12, right: 14 },
  heroIconCircle: { width: 40, height: 40, borderRadius: RADIUS.pill },
  heroBottom: { position: 'absolute', bottom: 0, left: 0, right: 0, paddingHorizontal: spacing.lg, paddingBottom: spacing.md, gap: SPACING.sm },
  heroTitle: { width: '65%', height: 26 },
  heroMetaRow: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  heroYearPill: { width: 42, height: 13 },
  heroGenrePill: { width: 58, height: 22, borderRadius: radius.pill },

  body: { paddingHorizontal: spacing.lg },

  pillsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md, marginBottom: spacing.sm },
  pill: { width: 80, height: 22, borderRadius: radius.pill },

  tagline: { width: '70%', height: 14, borderRadius: 6, marginBottom: spacing.md },

  scoresRow: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.lg },
  scoreCard: { flex: 1, borderRadius: radius.md, padding: spacing.md, borderWidth: 1, alignItems: 'center', gap: SPACING.sm },
  scoreLabel: { width: 50, height: 11 },
  scoreNumber: { width: 40, height: 28 },
  scorePlaceholder: { flex: 1, height: 100, borderRadius: radius.md },

  rateButton: { width: '100%', height: 48, borderRadius: radius.md, marginBottom: spacing.sm },
  predictPill: { width: 150, height: 28, borderRadius: radius.pill, marginBottom: spacing.lg },

  section: { marginBottom: spacing.lg },
  sectionLabel: { width: 100, height: 18, marginBottom: spacing.sm },

  line: { width: '100%', height: 13, borderRadius: 6, marginTop: 6 },

  castRow: { flexDirection: 'row', gap: spacing.sm },
  castItem: { alignItems: 'center', width: (SCREEN_WIDTH - spacing.lg * 2 - 4 * spacing.sm) / 5 },
  castAvatar: { width: 64, height: 64, borderRadius: 32, marginBottom: 6 },
  castName: { width: '80%', height: 9, borderRadius: 4 },

  galleryRow: { flexDirection: 'row', gap: spacing.sm },
  galleryImage: { width: 220, height: 130, borderRadius: radius.md },

  histogramCard: { borderRadius: radius.md, borderWidth: 1, padding: spacing.md, height: 120 },
  histogramBars: { flex: 1, flexDirection: 'row', gap: 6, alignItems: 'flex-end' },

  recRow: { flexDirection: 'row', gap: spacing.sm },
  recCard: { width: 110 },
  recPoster: { width: 110, height: 150, borderRadius: radius.md, marginBottom: 6 },
  recName: { width: '80%', height: 12 },

  filterRow: { flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.md },
  filterChip: { width: 90, height: 26, borderRadius: radius.pill },

  reviewCard: { borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.md, borderWidth: 1 },
  reviewHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  reviewName: { width: 100, height: 14 },
  reviewBadge: { width: 36, height: 20, borderRadius: radius.pill },
});
