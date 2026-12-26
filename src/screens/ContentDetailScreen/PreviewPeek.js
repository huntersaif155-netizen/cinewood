import React from 'react';
import { Modal, View, Text, TouchableOpacity, TouchableWithoutFeedback, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { AnimatePresence, MotiView } from 'moti';
import { Film, Star, User, X } from 'lucide-react-native';
import usePersonProfile from '../../hooks/usePersonProfile';
import PersonStatsRow from '../../components/PersonStatsRow';
import { SkeletonBlock } from '../../components/Skeleton';
import { useThemeColors } from '../../theme/palette';
import { RADIUS, TYPOGRAPHY, SPACING } from '../../theme/tokens';

// ─── Long-press "peek" preview ────────────────────────────────────────────────
// Shared by both CastCard (kind: 'person') and RecommendationCard
// (kind: 'title') long-presses. Kept as one small modal instead of two, since
// the two peeks only really differ in which fields they show, the
// open/dismiss mechanics (backdrop fade + card scale-spring via Moti,
// tap-outside or X to close) are identical.
export default function PreviewPeek({ visible, kind, data, onClose, onOpen, onOpenTitle }) {
  const colors = useThemeColors();
  const isPerson = kind === 'person';
  // Person peeks also load stats and their top five titles. The hook sits
  // above the early return so it runs on every render, and only fetches
  // while a person peek is actually open.
  const { loading, error, profile, ratedCount } = usePersonProfile(
    data?.personId, 'Acting', !!visible && isPerson && !!data?.personId,
  );
  if (!data) return null;

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <AnimatePresence>
        {visible && (
          <TouchableWithoutFeedback onPress={onClose}>
            <MotiView
              from={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ type: 'timing', duration: 160 }}
              style={styles.backdrop}
            >
              <TouchableWithoutFeedback onPress={() => {}}>
                <MotiView
                  from={{ opacity: 0, scale: 0.88, translateY: 14 }}
                  animate={{ opacity: 1, scale: 1, translateY: 0 }}
                  exit={{ opacity: 0, scale: 0.9, translateY: 8 }}
                  transition={{ type: 'spring', damping: 16, mass: 0.7 }}
                  style={[styles.card, isPerson && styles.cardPerson, { backgroundColor: colors.surface, borderColor: colors.surface }]}
                >
                  <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                    <X size={16} color={colors.textSecondary} />
                  </TouchableOpacity>

                  {data.imageUrl ? (
                    <Image
                      source={{ uri: data.imageUrl }}
                      style={isPerson ? styles.personImage : styles.titleImage}
                      contentFit="cover"
                      transition={150}
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <View style={[isPerson ? styles.personImage : styles.titleImage, styles.imagePlaceholder, { backgroundColor: colors.bg }]}>
                      {isPerson ? <User size={28} color={colors.textSecondary} /> : <Film size={28} color={colors.textSecondary} />}
                    </View>
                  )}

                  <Text style={[styles.name, { color: colors.text }]} numberOfLines={2}>{data.name}</Text>
                  {!!data.subtitle && (
                    <Text style={[styles.subtitle, { color: colors.textSecondary }]} numberOfLines={1}>{data.subtitle}</Text>
                  )}

                  {!isPerson && data.rating != null && (
                    <View style={styles.ratingRow}>
                      <Star size={13} color={colors.secondary} fill={colors.secondary} />
                      <Text style={[styles.ratingText, { color: colors.secondary }]}>{data.rating}</Text>
                    </View>
                  )}

                  {isPerson && !!data.personId && !error && (
                    <>
                      <PersonStatsRow stats={profile?.stats} ratedCount={ratedCount} loading={loading} compact />
                      {loading ? (
                        <View style={styles.topRow}>
                          {[0, 1, 2, 3, 4].map((i) => <SkeletonBlock key={i} width={TOP_W} height={TOP_H} radius={RADIUS.sm} />)}
                        </View>
                      ) : profile?.topTitles?.length > 0 ? (
                        <View style={{ alignSelf: 'stretch', marginTop: SPACING.md }}>
                          <Text style={[styles.topLabel, { color: colors.textSecondary }]}>TOP {profile.topTitles.length} POPULAR TITLES</Text>
                          <View style={styles.topRow}>
                            {profile.topTitles.map((t) => (
                              <TouchableOpacity
                                key={`${t.mediaType}-${t.tmdbId}`}
                                activeOpacity={0.8}
                                onPress={() => { onClose(); onOpenTitle && onOpenTitle(t); }}
                              >
                                <Image
                                  source={{ uri: t.posterUrl }}
                                  style={{ width: TOP_W, height: TOP_H, borderRadius: RADIUS.sm, backgroundColor: colors.bg }}
                                  contentFit="cover"
                                  transition={120}
                                  cachePolicy="memory-disk"
                                />
                                {t.tmdbRating != null && (
                                  <View style={styles.topRating}>
                                    <Star size={8} color={colors.secondary} fill={colors.secondary} />
                                    <Text style={[styles.topRatingText, { color: colors.secondary }]}>{t.tmdbRating}</Text>
                                  </View>
                                )}
                              </TouchableOpacity>
                            ))}
                          </View>
                        </View>
                      ) : null}
                    </>
                  )}

                  {!!data.overview && (
                    <Text style={[styles.overview, { color: colors.textSecondary }]} numberOfLines={4}>
                      {data.overview}
                    </Text>
                  )}

                  <TouchableOpacity
                    onPress={() => { onClose(); onOpen && onOpen(data); }}
                    style={[styles.openBtn, { backgroundColor: colors.primary }]}
                  >
                    <Text style={styles.openBtnText}>{isPerson ? 'View profile' : 'View title'}</Text>
                  </TouchableOpacity>
                </MotiView>
              </TouchableWithoutFeedback>
            </MotiView>
          </TouchableWithoutFeedback>
        )}
      </AnimatePresence>
    </Modal>
  );
}

const TOP_W = 54;
const TOP_H = 81;

const styles = StyleSheet.create({
  backdrop: {
    flex: 1, backgroundColor: 'rgba(6,10,16,0.72)',
    alignItems: 'center', justifyContent: 'center', padding: SPACING.xl,
  },
  card: {
    width: '100%', maxWidth: 300, borderRadius: RADIUS.lg,
    borderWidth: 1, padding: SPACING.lg, alignItems: 'center',
  },
  cardPerson: { maxWidth: 340 },
  topLabel: { ...TYPOGRAPHY.overline, textAlign: 'center', marginBottom: 6 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignSelf: 'stretch', marginTop: SPACING.sm },
  topRating: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2, marginTop: 3 },
  topRatingText: { fontFamily: 'Nunito-Bold', fontSize: 10 },
  closeBtn: { position: 'absolute', top: 10, right: 10, zIndex: 2 },
  personImage: { width: 84, height: 84, borderRadius: 42, marginBottom: SPACING.sm },
  titleImage: { width: 120, height: 170, borderRadius: RADIUS.md, marginBottom: SPACING.sm },
  imagePlaceholder: { alignItems: 'center', justifyContent: 'center' },
  name: { fontFamily: 'Nunito-Bold', fontSize: 17, textAlign: 'center' },
  subtitle: { ...TYPOGRAPHY.caption, marginTop: 2, textAlign: 'center' },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6 },
  ratingText: { ...TYPOGRAPHY.captionBold },
  overview: { ...TYPOGRAPHY.caption, marginTop: SPACING.sm, textAlign: 'center', lineHeight: 18 },
  openBtn: {
    marginTop: SPACING.md, paddingHorizontal: SPACING.xl, paddingVertical: 10,
    borderRadius: RADIUS.pill,
  },
  openBtnText: { color: '#fff', fontFamily: 'Nunito-Bold', fontSize: 13.5 },
});
