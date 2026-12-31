import { tabSwipeGuardProps } from '../services/tabSwipeLock';
import React, { useCallback, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { Film, TrendingUp, Users, Sparkles, Heart, Flame, Info } from 'lucide-react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useThemeColors } from '../theme/palette';
import { shadow, TYPOGRAPHY } from '../theme/tokens';
import { getTasteCompatibility, SHARED_CONFIDENCE_CAP } from '../services/compatibility';
import { getPrivacySettings, canView } from '../services/privacy';
import { getFriendshipStatus } from '../services/db';
import { recordCompatibilityBadgeProgress, evaluateBadgeProgress } from '../services/badges';
import { MorphSource, goDetail } from '../components/CardMorph';

const POSTER_W = 84;

function SectionTitle({ children, Icon, colors }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 12 }}>
      {Icon && (
        <View style={{ width: 26, height: 26, borderRadius: 8, backgroundColor: `${colors.primary}1A`, alignItems: 'center', justifyContent: 'center' }}>
          <Icon size={14} color={colors.primary} />
        </View>
      )}
      <Text style={{ ...TYPOGRAPHY.headingXS, color: colors.text }}>{children}</Text>
    </View>
  );
}

function EmptyCard({ children, colors }) {
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.surface, alignItems: 'center', paddingVertical: 22 }]}>
      <Info size={18} color={colors.textSecondary} style={{ marginBottom: 6 }} />
      <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, textAlign: 'center' }}>{children}</Text>
    </View>
  );
}

// Small "who's which color" key shown once near the top, so every bar below
// can rely on color alone without repeating both names everywhere.
function ColorLegend({ nameA, nameB, colors }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 20, marginTop: 14, marginBottom: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: colors.primary }} />
        <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.textSecondary }}>{nameA}</Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: colors.tertiary }} />
        <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.textSecondary }}>{nameB}</Text>
      </View>
    </View>
  );
}

// One shared title's rating-agreement bar: two dots on a 0-10 track showing
// where each person landed, connected by a line whose length is the gap.
// Track width is measured via onLayout instead of a hardcoded pixel value,
// so it fills the card on any screen size instead of leaving dead space (or
// worse, running into the label) on narrower/wider phones.
function AgreementRow({ item, colors, isLast }) {
  const [trackWidth, setTrackWidth] = useState(0);
  const xA = (item.starsA / 10) * trackWidth;
  const xB = (item.starsB / 10) * trackWidth;
  const left = Math.min(xA, xB);
  const width = Math.max(2, Math.abs(xA - xB));
  return (
    <View style={{ marginBottom: isLast ? 0 : 18 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 }}>
        <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.text, flexShrink: 1, marginRight: 8 }} numberOfLines={1}>
          {item.name}
        </Text>
        <Text style={{ ...TYPOGRAPHY.captionBold }}>
          <Text style={{ color: colors.primary }}>{item.starsA}</Text>
          <Text style={{ color: colors.textSecondary }}> / </Text>
          <Text style={{ color: colors.tertiary }}>{item.starsB}</Text>
        </Text>
      </View>
      <View onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)} style={{ width: '100%', height: 6, borderRadius: 3, backgroundColor: colors.border }}>
        {trackWidth > 0 && (
          <>
            <View style={{ position: 'absolute', left, width, height: 6, borderRadius: 3, backgroundColor: `${colors.primary}55` }} />
            <View style={{ position: 'absolute', left: xA - 5, top: -4, width: 14, height: 14, borderRadius: 7, backgroundColor: colors.primary, borderWidth: 2, borderColor: colors.surface }} />
            <View style={{ position: 'absolute', left: xB - 5, top: -4, width: 14, height: 14, borderRadius: 7, backgroundColor: colors.tertiary, borderWidth: 2, borderColor: colors.surface }} />
          </>
        )}
      </View>
    </View>
  );
}

function PosterCard({ item, subtitle, subtitleColor, onPress, colors }) {
  return (
    <MorphSource style={{ width: POSTER_W }} box={{ x: 0, y: 0, w: POSTER_W, h: POSTER_W * 1.5 }} radius={10} poster={item.thumbnailUrl} nativeImage>
    {(open) => (
    <TouchableOpacity style={{ width: POSTER_W }} activeOpacity={0.85} onPress={() => onPress(open)}>
      {item.thumbnailUrl ? (
        <Image source={{ uri: item.thumbnailUrl }} style={[styles.poster, { backgroundColor: colors.surface }]} />
      ) : (
        <View style={[styles.poster, styles.posterPlaceholder, { backgroundColor: colors.surface }]}>
          <Film size={18} color={colors.textSecondary} />
        </View>
      )}
      <Text style={{ ...TYPOGRAPHY.overline, color: colors.text, marginTop: 6 }} numberOfLines={1}>
        {item.name}
      </Text>
      {subtitle ? (
        <Text style={{ ...TYPOGRAPHY.tiny, color: subtitleColor || colors.textSecondary, marginTop: 1 }} numberOfLines={1}>
          {subtitle}
        </Text>
      ) : null}
    </TouchableOpacity>
    )}
    </MorphSource>
  );
}

function PosterRow({ items, colors, navigation, subtitleFor, subtitleColor, emptyText }) {
  if (!items.length) return <EmptyCard colors={colors}>{emptyText || 'Nothing here yet.'}</EmptyCard>;
  return (
    <ScrollView horizontal {...tabSwipeGuardProps} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
      {items.map((item) => (
        <PosterCard
          key={item.contentId}
          item={item}
          colors={colors}
          subtitle={subtitleFor ? subtitleFor(item) : null}
          subtitleColor={subtitleColor}
          onPress={(open) => goDetail(open, navigation, item.contentId)}
        />
      ))}
    </ScrollView>
  );
}

// Simple horizontal bar comparing two people's average rating in a genre.
// Same responsive-width treatment as AgreementRow.
function GenreBar({ row, colors, isLast }) {
  const [trackWidth, setTrackWidth] = useState(0);
  const wA = row.avgStarsA != null && trackWidth ? (row.avgStarsA / 10) * trackWidth : 0;
  const wB = row.avgStarsB != null && trackWidth ? (row.avgStarsB / 10) * trackWidth : 0;
  return (
    <View style={{ marginBottom: isLast ? 0 : 16 }}>
      <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.text, marginBottom: 6 }}>{row.genre}</Text>
      <View style={{ gap: 5 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.border }}>
            <View style={{ width: wA, height: 6, borderRadius: 3, backgroundColor: colors.primary }} />
          </View>
          <Text style={{ fontSize: 11, color: colors.textSecondary, fontFamily: 'Nunito-Bold', width: 24, textAlign: 'right' }}>
            {row.avgStarsA != null ? row.avgStarsA : '-'}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.border }}>
            <View style={{ width: wB, height: 6, borderRadius: 3, backgroundColor: colors.tertiary }} />
          </View>
          <Text style={{ fontSize: 11, color: colors.textSecondary, fontFamily: 'Nunito-Bold', width: 24, textAlign: 'right' }}>
            {row.avgStarsB != null ? row.avgStarsB : '-'}
          </Text>
        </View>
      </View>
    </View>
  );
}

// Self-contained stat cell, its own box with padding, so a long label can
// never bleed into its neighbor the way the old loose flex:1 columns did.
function StatCell({ value, label, colors }) {
  return (
    <View style={[styles.statCell, { backgroundColor: colors.bg, borderColor: colors.separator }]}>
      <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text }} numberOfLines={1}>
        {value}
      </Text>
      <Text style={{ ...TYPOGRAPHY.micro, color: colors.textSecondary, textAlign: 'center', marginTop: 2 }} numberOfLines={2}>
        {label}
      </Text>
    </View>
  );
}

export default function CompatibilityScreen({ navigation, route }) {
  const colors = useThemeColors();
  const { userIdA, userIdB, nameA = 'You', nameB = 'Them' } = route?.params || {};
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      setLoading(true);
      setError(null);

      (async () => {
        try {
          // Re-check the target's privacy here too, this screen is
          // reachable by a direct navigation, not just by tapping the card
          // on their profile (which already gates it), so it needs its own
          // gate rather than trusting the caller.
          const [isFriendStatus, privacy] = await Promise.all([
            getFriendshipStatus(userIdA, userIdB),
            getPrivacySettings(userIdB),
          ]);
          const isFriend = isFriendStatus === 'friends';
          const visArgs = { viewerUid: userIdA, targetUid: userIdB, isFriend, privacy };
          const allowed = canView({ ...visArgs, field: 'account' }) && canView({ ...visArgs, field: 'compatibility' });
          if (!allowed) {
            if (!cancelled) { setError('This person has kept their taste compatibility private.'); setLoading(false); }
            return;
          }
          // This page shows personalizedRecommendations, which needs the
          // full content catalog to scan for unrated titles -- worth the
          // extra reads here since it's the one place that data is used.
          const result = await getTasteCompatibility(userIdA, userIdB, { full: true });
          if (!cancelled) setData(result);
          // Movie Buddy / Twin Tastes, on-demand only, right here where the
          // compatibility engine already did the work, never a background
          // scan of both users' full histories on a normal profile load.
          if (result?.viewingHabits?.sharedTitlesCount >= SHARED_CONFIDENCE_CAP) {
            recordCompatibilityBadgeProgress(userIdA, {
              sharedRatingsCount: result.viewingHabits.sharedTitlesCount,
              tasteMatchPercent: result.tasteMatchPercent,
            }).then((stats) => stats && evaluateBadgeProgress(userIdA, stats)).catch(() => {});
          }
        } catch (err) {
          if (!cancelled) setError(err.message || 'Something went wrong.');
        } finally {
          if (!cancelled) setLoading(false);
        }
      })();

      return () => { cancelled = true; };
    }, [userIdA, userIdB])
  );

  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (error || !data) {
    return (
      <View style={[styles.container, { backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: 24 }]}>
        <Text style={{ color: colors.textSecondary, fontFamily: 'Nunito', textAlign: 'center' }}>
          {error || "Couldn't load this comparison."}
        </Text>
      </View>
    );
  }

  const {
    tasteMatchPercent, label, ratingSimilarityGraph, sharedFavorites,
    biggestDisagreements, oppositeOpinions, genreOverlap, viewingHabits,
    personalizedRecommendations,
  } = data;

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48 }}>
        <View style={[styles.heroCard, { backgroundColor: colors.surface, borderColor: colors.surface }, shadow(colors, 'float')]}>
          <View style={[styles.heroCircle, { borderColor: colors.primary, backgroundColor: `${colors.primary}12` }]}>
            <Text style={{ fontFamily: 'Fredoka-SemiBold', fontSize: 26, color: colors.primary }}>
              {tasteMatchPercent != null ? `${tasteMatchPercent}%` : '-'}
            </Text>
          </View>
          <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text, marginTop: 12 }}>{label}</Text>
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 2, textAlign: 'center' }}>
            {nameA} & {nameB}'s taste compatibility
          </Text>
          {tasteMatchPercent != null && (
            <View style={[styles.heroMeterTrack, { backgroundColor: colors.border }]}>
              <View style={[styles.heroMeterFill, { width: `${Math.max(4, Math.min(100, tasteMatchPercent))}%`, backgroundColor: colors.primary }]} />
            </View>
          )}
          <ColorLegend nameA={nameA} nameB={nameB} colors={colors} />
        </View>

        <View style={styles.section}>
          <SectionTitle Icon={TrendingUp} colors={colors}>Rating Similarity</SectionTitle>
          {ratingSimilarityGraph.length > 0 ? (
            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
              {ratingSimilarityGraph.slice(0, 8).map((item, i, arr) => (
                <AgreementRow key={item.contentId} item={item} colors={colors} isLast={i === arr.length - 1} />
              ))}
            </View>
          ) : (
            <EmptyCard colors={colors}>You haven't rated any of the same titles yet.</EmptyCard>
          )}
        </View>

        <View style={styles.section}>
          <SectionTitle Icon={Heart} colors={colors}>Shared Favorites</SectionTitle>
          <PosterRow
            items={sharedFavorites}
            colors={colors}
            navigation={navigation}
            subtitleFor={(i) => `${i.starsA} / ${i.starsB}`}
            emptyText="No shared favorites yet, nothing you've both rated highly."
          />
        </View>

        <View style={styles.section}>
          <SectionTitle Icon={Flame} colors={colors}>Biggest Disagreements</SectionTitle>
          <PosterRow
            items={biggestDisagreements}
            colors={colors}
            navigation={navigation}
            subtitleFor={(i) => `${i.starsA} / ${i.starsB}`}
            subtitleColor={colors.lost}
            emptyText="No major disagreements, your ratings mostly line up."
          />
          {oppositeOpinions.length > 0 && (
            <View style={{ marginTop: 14 }}>
              <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginBottom: 10 }}>
                Total opposites, one of you loved it, the other couldn't stand it:
              </Text>
              <PosterRow
                items={oppositeOpinions}
                colors={colors}
                navigation={navigation}
                subtitleFor={(i) => `${i.starsA} / ${i.starsB}`}
                subtitleColor={colors.lost}
              />
            </View>
          )}
        </View>

        <View style={styles.section}>
          <SectionTitle colors={colors}>Genre Overlap</SectionTitle>
          {genreOverlap.length > 0 ? (
            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
              {genreOverlap.slice(0, 8).map((row, i, arr) => (
                <GenreBar key={row.genre} row={row} colors={colors} isLast={i === arr.length - 1} />
              ))}
            </View>
          ) : (
            <EmptyCard colors={colors}>Not enough ratings yet to compare genres.</EmptyCard>
          )}
        </View>

        <View style={styles.section}>
          <SectionTitle Icon={Users} colors={colors}>Viewing Habits</SectionTitle>
          <View style={styles.statsGrid}>
            <StatCell value={viewingHabits.totalRatedA} label={`${nameA} rated`} colors={colors} />
            <StatCell value={viewingHabits.totalRatedB} label={`${nameB} rated`} colors={colors} />
            <StatCell
              value={viewingHabits.avgRatingGivenA != null ? viewingHabits.avgRatingGivenA.toFixed(1) : '-'}
              label={`${nameA}'s avg rating`}
              colors={colors}
            />
            <StatCell
              value={viewingHabits.avgRatingGivenB != null ? viewingHabits.avgRatingGivenB.toFixed(1) : '-'}
              label={`${nameB}'s avg rating`}
              colors={colors}
            />
            <StatCell value={viewingHabits.sharedTitlesCount} label="Shared titles" colors={colors} />
            <StatCell value={`${viewingHabits.overlapPercentOfA}%`} label="Of your library shared" colors={colors} />
          </View>
        </View>

        <View style={styles.section}>
          <SectionTitle Icon={Sparkles} colors={colors}>Picks For Both of You</SectionTitle>
          <PosterRow items={personalizedRecommendations} colors={colors} navigation={navigation} emptyText="No joint picks yet, rate a few more titles." />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  heroCard: {
    alignItems: 'center', padding: 24, borderRadius: 20, borderWidth: 1,
  },
  heroCircle: {
    width: 88, height: 88, borderRadius: 44, borderWidth: 3,
    alignItems: 'center', justifyContent: 'center',
  },
  heroMeterTrack: {
    width: '100%', height: 6, borderRadius: 3, marginTop: 16, overflow: 'hidden',
  },
  heroMeterFill: { height: 6, borderRadius: 3 },
  section: { marginTop: 26 },
  card: { borderRadius: 16, borderWidth: 1, padding: 16 },
  poster: { width: POSTER_W, height: POSTER_W * 1.5, borderRadius: 10 },
  posterPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  statCell: {
    width: '47.5%', borderWidth: 1, borderRadius: 14,
    paddingVertical: 14, paddingHorizontal: 8, alignItems: 'center',
  },
});
