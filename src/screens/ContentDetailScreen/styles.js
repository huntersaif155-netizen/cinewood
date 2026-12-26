import { StyleSheet } from 'react-native';
import { SPACING, RADIUS, TYPOGRAPHY } from '../../theme/tokens';
import { HERO_HEIGHT } from '../../components/ContentDetailSkeleton';
import { spacing, radius } from './constants';

const styles = StyleSheet.create({
  container: { flex: 1 },

  // Hero
  heroWrap: { position: 'relative', overflow: 'hidden' },
  heroImage: { width: '100%', height: HERO_HEIGHT },
  heroPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  heroBookmark: {
    position: 'absolute', top: 12, right: 14,
    backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: radius.pill,
    padding: SPACING.sm,
  },
  heroBurst: {
    position: 'absolute',
    width: 88,
    height: 88,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },

  // Friends who watched
  friendsWatchedRow: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: SPACING.lg, marginTop: SPACING.sm, marginBottom: SPACING.xs,
  },
  friendsWatchedAvatar: { width: 24, height: 24, borderRadius: 12, borderWidth: 2 },
  friendsWatchedAvatarFallback: { alignItems: 'center', justifyContent: 'center' },
  tmdbBadge: {
    position: 'absolute', top: 12, left: 14,
    flexDirection: 'row', alignItems: 'center', gap: SPACING.xs,
    backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: radius.pill,
    paddingHorizontal: 10, paddingVertical: 5,
    borderWidth: 1,
  },
  tmdbBadgeText: { ...TYPOGRAPHY.captionBold },
  heroBottom: {
    position: 'absolute', bottom: 0, left: 0, right: 0,
    paddingHorizontal: spacing.lg, paddingBottom: spacing.md,
  },
  heroTitle: { fontFamily: 'Nunito-Bold', fontSize: 26, lineHeight: 31, letterSpacing: -0.3, color: '#fff', textShadowColor: 'rgba(0,0,0,0.6)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4 },
  heroMetaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: SPACING.xs },
  heroMeta: { ...TYPOGRAPHY.caption, color: 'rgba(255,255,255,0.65)' },
  heroGenreChip: {
    borderRadius: radius.pill, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)',
    backgroundColor: 'rgba(255,255,255,0.12)', paddingHorizontal: 9, paddingVertical: 3,
  },
  heroGenreChipText: { fontSize: 11.5, fontFamily: 'Nunito-Bold', color: '#fff' },

  // Info pills
  pillsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md, marginBottom: spacing.sm },
  infoPill: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    borderRadius: radius.pill,
    paddingHorizontal: 10, paddingVertical: 5,
    borderWidth: 1,
  },
  infoPillText: { ...TYPOGRAPHY.caption },

  tagline: { fontSize: 14, fontStyle: 'italic', marginBottom: spacing.md, fontFamily: 'Nunito' },

  // Keywords
  keywordsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  keywordChip: {
    borderRadius: radius.pill,
    borderWidth: 1,
    paddingHorizontal: 10, paddingVertical: 5,
  },
  keywordText: { ...TYPOGRAPHY.caption },

  // Episodes — now just the link row that opens the Episodes screen.
  episodesLinkRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderRadius: radius.md, borderWidth: 1, padding: spacing.md,
  },

  // Scores row
  scoresRow: {
    flexDirection: 'row', gap: spacing.md, marginBottom: spacing.lg,
  },
  scoreCard: {
    flex: 1, borderRadius: radius.md,
    padding: spacing.md, borderWidth: 1,
    alignItems: 'center', gap: 2,
  },
  scoreLabel: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, marginBottom: 2 },
  scoreLabelText: { ...TYPOGRAPHY.overline },
  scoreNumber: { fontSize: 28, fontFamily: 'Nunito-Bold', letterSpacing: -0.5 },

  // Sections
  section: { marginBottom: spacing.lg },
  horizontalCarousel: { marginHorizontal: -spacing.lg },
  horizontalCarouselContent: { paddingHorizontal: spacing.lg, gap: spacing.sm },

  // Trailer
  // Photo gallery
  galleryImage: {
    width: 220, height: 130, borderRadius: radius.md,
  },
  trailerTileOverlay: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    borderRadius: radius.md, backgroundColor: 'rgba(0,0,0,0.28)',
    alignItems: 'center', justifyContent: 'center', gap: 6,
  },
  trailerTilePlay: {
    width: 40, height: 40, borderRadius: RADIUS.lg,
    backgroundColor: 'rgba(204,0,0,0.9)',
    alignItems: 'center', justifyContent: 'center',
  },
  trailerTileLabel: { color: '#fff', ...TYPOGRAPHY.captionBold },

  // Cast
  castCard: { alignItems: 'center', width: 80 },
  castPhoto: { width: 64, height: 64, borderRadius: 32, marginBottom: 6 },
  castPhotoPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  castFollowBadge: { position: 'absolute', top: 34, right: 6 },
  castName: { ...TYPOGRAPHY.captionBold, textAlign: 'center' },
  castChar: { fontSize: 11, textAlign: 'center', marginTop: 1, fontFamily: 'Nunito' },

  // Review filter chips
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginBottom: spacing.md },
  filterChip: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: spacing.sm, paddingVertical: 6, borderRadius: radius.pill,
    borderWidth: 1,
  },
  filterChipText: { ...TYPOGRAPHY.captionBold },
  filterChipTextActive: { color: '#fff' },

  // Review sort dropdown
  sortMenu: {
    position: 'absolute', top: 34, right: 0, zIndex: 20,
    borderRadius: radius.md, borderWidth: 1, paddingVertical: 4, minWidth: 140,
    shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 6,
  },
  sortMenuItem: { paddingVertical: 9, paddingHorizontal: spacing.md },

  // Review card extras
  recommendPill: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.xs,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm, paddingVertical: 3, borderWidth: 1,
  },
  recommendPillText: { ...TYPOGRAPHY.overline },
  spoilerToggle: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.sm },
  spoilerBlock: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1, borderStyle: 'dashed',
    padding: spacing.md, marginTop: spacing.sm,
  },
  spoilerBlockText: { ...TYPOGRAPHY.captionBold },

  // Recommendation cards
  recCard: { width: 110 },
  recPoster: {
    width: 110, height: 150, borderRadius: radius.md,
    marginBottom: 6,
  },
  recPosterPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  recLoadingOverlay: {
    position: 'absolute', top: 0, left: 0, width: 110, height: 150,
    borderRadius: radius.md, backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center', justifyContent: 'center',
  },
  recName: { ...TYPOGRAPHY.captionBold },
  recRatingRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 2 },
  recRatingText: { ...TYPOGRAPHY.overline },

  // Rating section
  myRatingCard: {
    borderRadius: radius.md,
    padding: spacing.md, borderWidth: 1,
  },
  changeRatingBtn: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radius.pill,
  },
  rateButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: spacing.sm, borderRadius: radius.md, paddingVertical: 14,
    shadowOpacity: 0.4, shadowRadius: 10, elevation: 5,
  },
  rateButtonText: { color: '#fff', fontFamily: 'Nunito-Bold', fontSize: 16 },

  // Review cards
  reviewCard: {
    borderRadius: radius.md,
    padding: spacing.md, marginBottom: spacing.md,
    borderLeftWidth: 3,
  },
  reviewHeadline: {
    fontFamily: 'Nunito-Bold', fontSize: 16.5, marginTop: spacing.sm, lineHeight: 22,
  },
  reviewActionsRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    marginTop: spacing.sm,
  },
  reviewReactions: { flexDirection: 'row', gap: spacing.xs },
  editPill: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.xs,
    paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill,
  },
  tag: {
    fontSize: 12, paddingVertical: 2, paddingHorizontal: SPACING.sm, borderRadius: radius.pill,
  },
  editInput: {
    borderRadius: radius.sm,
    padding: spacing.sm, marginTop: spacing.sm,
    minHeight: 80, textAlignVertical: 'top', fontFamily: 'Nunito',
  },

  // Comments
  commentsBox: { marginTop: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1 },
  commentRow: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: spacing.sm, gap: spacing.sm },
  reactionRow: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  reactionCount: { fontSize: 11 },
  commentComposer: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xs,
  },
  commentInput: {
    flex: 1, borderRadius: radius.pill,
    paddingHorizontal: spacing.md, paddingVertical: 10,
    borderWidth: 1, fontFamily: 'Nunito',
  },

  // Photo lightbox — own PanResponder-based pinch/pan zoom (LightboxPage)
  // plus a plain pagingEnabled ScrollView for swipe-between-photos, no
  // third-party gallery library.
  lightboxBackdrop: { flex: 1, backgroundColor: 'rgba(6,10,16,0.97)' },
  lightboxClose: {
    position: 'absolute', top: 54, right: 20, padding: SPACING.sm,
    backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: RADIUS.lg,
    zIndex: 10,
  },
  lightboxCounterWrap: {
    position: 'absolute', bottom: 40, alignSelf: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: radius.pill,
    paddingHorizontal: 12, paddingVertical: 5,
  },
  lightboxCounter: { color: '#fff', ...TYPOGRAPHY.captionBold, minWidth: 46, textAlign: 'center' },

  // Error / retry state (initial load failure)
  errorContainer: {
    flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl,
  },
  retryButton: {
    borderRadius: radius.pill, paddingHorizontal: spacing.xl, paddingVertical: 12,
  },
  retryButtonText: { color: '#fff', fontFamily: 'Nunito-Bold', fontSize: 15 },

  // Reviews "Load more"
  loadMoreBtn: {
    alignItems: 'center', justifyContent: 'center',
    borderRadius: radius.pill, borderWidth: 1,
    paddingVertical: 10, marginTop: spacing.xs, marginBottom: spacing.md,
  },
});

export default styles;
