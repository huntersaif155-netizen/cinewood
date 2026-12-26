import { tabSwipeGuardProps } from '../services/tabSwipeLock';
import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, Image, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import { Film, Calendar, Hourglass } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { getTVSeasonEpisodes, formatMinutes } from '../services/tmdb';

const spacing = { xs: 4, sm: 8, md: 16, lg: 20 };

// Was previously a section inline on ContentDetailScreen, moved to its own
// screen since a long episode list made the content page feel endless and
// buried the rest of the title's info below it. ContentDetailScreen now
// just shows a "See Episodes" row that opens this.
export default function EpisodesScreen({ route }) {
  const colors = useThemeColors();
  const { tmdbId, seasons = [], contentName, totalRuntimeMinutes } = route?.params || {};
  const [selectedSeason, setSelectedSeason] = useState(seasons[0]?.seasonNumber ?? null);
  const [episodes, setEpisodes] = useState([]);
  const [loading, setLoading] = useState(false);

  // Total watch time across every episode of every season, summed once
  // (in tmdb.js, when the show's details were fetched) rather than here,
  // since re-summing would mean fetching every season's episode list just
  // to show one number.
  const totalEpisodeCount = seasons.reduce((sum, s) => sum + (s.episodeCount || 0), 0);
  const totalHoursLabel = formatMinutes(totalRuntimeMinutes);

  useEffect(() => {
    if (!tmdbId || selectedSeason == null) return;
    let cancelled = false;
    setLoading(true);
    getTVSeasonEpisodes(tmdbId, selectedSeason).then((eps) => {
      if (cancelled) return;
      setEpisodes(eps);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [tmdbId, selectedSeason]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {contentName && (
        <Text style={{ ...TYPOGRAPHY.title, color: colors.text, paddingHorizontal: spacing.lg, paddingTop: spacing.md }}>
          {contentName}
        </Text>
      )}

      {(totalHoursLabel || totalEpisodeCount > 0) && (
        <View
          style={[
            styles.totalRuntimeBadge,
            { backgroundColor: colors.surface, borderColor: colors.surface, marginHorizontal: spacing.lg },
          ]}
        >
          <Hourglass size={14} color={colors.primary} />
          <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption }}>
            {[
              seasons.length ? `${seasons.length} season${seasons.length === 1 ? '' : 's'}` : null,
              totalEpisodeCount > 0 ? `${totalEpisodeCount} episode${totalEpisodeCount === 1 ? '' : 's'}` : null,
            ].filter(Boolean).join(' · ')}
            {totalHoursLabel ? (
              <Text style={{ color: colors.primary, fontFamily: 'Nunito-Bold' }}> · {totalHoursLabel} total</Text>
            ) : null}
          </Text>
        </View>
      )}

      <ScrollView
        horizontal
        {...tabSwipeGuardProps}
        showsHorizontalScrollIndicator={false}
        style={styles.seasonRow}
        contentContainerStyle={styles.seasonRowContent}
      >
        {seasons.map((s, i) => {
          const active = s.seasonNumber === selectedSeason;
          return (
            <TouchableOpacity
              key={s.seasonNumber}
              style={[
                styles.seasonChip,
                { backgroundColor: active ? colors.primary : colors.surface, borderColor: active ? colors.primary : colors.border },
                i > 0 && { marginLeft: spacing.sm },
              ]}
              onPress={() => { Haptics.selectionAsync(); setSelectedSeason(s.seasonNumber); }}
            >
              <Text style={[styles.seasonChipText, { color: active ? '#fff' : colors.text }]} numberOfLines={1}>
                {s.name || `Season ${s.seasonNumber}`}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.md }}>
        {loading ? (
          <ActivityIndicator color={colors.primary} style={{ marginVertical: spacing.md }} />
        ) : episodes.length === 0 ? (
          <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption }}>No episode info for this season.</Text>
        ) : (
          episodes.map((ep) => (
            <View key={ep.id} style={styles.episodeRow}>
              <View style={[styles.episodeStillWrap, { backgroundColor: colors.surface }]}>
                {ep.stillUrl ? (
                  <Image source={{ uri: ep.stillUrl }} style={styles.episodeStill} resizeMode="cover" />
                ) : (
                  <View style={[styles.episodeStill, styles.episodeStillPlaceholder]}>
                    <Film size={20} color={colors.textSecondary} />
                  </View>
                )}
              </View>
              <View style={styles.episodeInfo}>
                <Text style={[styles.episodeTitle, { color: colors.text }]} numberOfLines={1}>
                  {ep.episodeNumber}. {ep.name}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  {ep.airDate && <Calendar size={11} color={colors.textSecondary} />}
                  <Text style={[styles.episodeMeta, { color: colors.textSecondary }]}>
                    {[ep.airDate, ep.runtime ? `${ep.runtime}m` : null].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                {ep.overview && (
                  <Text style={[styles.episodeOverview, { color: colors.textSecondary }]} numberOfLines={3}>
                    {ep.overview}
                  </Text>
                )}
              </View>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  totalRuntimeBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    borderRadius: 12, borderWidth: 1,
    paddingHorizontal: 12, paddingVertical: 8, marginTop: 10,
  },
  // Explicit height (rather than leaving it to auto-measure) so the pill's
  // border + vertical padding never get clipped inside the horizontal
  // ScrollView, a bare `marginTop`-only style on the ScrollView left its
  // cross-axis size under-measured, cutting the chips off top/bottom.
  seasonRow: { marginTop: spacing.md, height: 42, flexGrow: 0 },
  seasonRowContent: {
    paddingLeft: spacing.lg,
    paddingRight: spacing.lg + spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
  },
  seasonChip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, borderWidth: 1 },
  seasonChipText: { ...TYPOGRAPHY.captionBold },
  episodeRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md },
  episodeStillWrap: { width: 140, height: 79, borderRadius: 10, overflow: 'hidden' },
  episodeStill: { width: '100%', height: '100%' },
  episodeStillPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  episodeInfo: { flex: 1, justifyContent: 'center' },
  episodeTitle: { ...TYPOGRAPHY.bodySmallBold },
  episodeMeta: { ...TYPOGRAPHY.micro, marginTop: 2 },
  episodeOverview: { ...TYPOGRAPHY.caption, marginTop: 4, lineHeight: 16 },
});
