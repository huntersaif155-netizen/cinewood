import React, { useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { Bookmark, BookmarkCheck, Star, Info, X, Check } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { MorphSource } from './CardMorph';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, RADIUS, SPACING } from '../theme/tokens';
import {
  addToWatchlist, removeFromWatchlist, addRating, logActivity,
} from '../services/db';
import { recordWatchlistSizeChanged, recordRatingAdded, evaluateBadgeProgress, recordCfinderFollowThrough } from '../services/badges';
import { ensureContentForTmdbItem, dismissCfinderPicks } from '../services/cfinder';
import { auth } from '../services/firebase';
import RatingBadge from './RatingBadge';
import RateModal from './RateModal';
import RateChoiceModal from './RateChoiceModal';
import SeasonRatingModal from './SeasonRatingModal';
import { getTMDbSeasonInfo } from '../services/tmdb';
import { buildSeasonMeta, mergeSeasonRating, ratedSeasonNumbers, isPartialRating, countedRuntimeMinutes, formatSeasonLabel } from '../services/seasonRatings';
// Duels challenge detection, this card is a second rating-submission path
// (Cfinder's swipe/discover flow) independent of ContentDetailScreen's own
// rating flow, which already has this trigger. A rating written here with
// no visibility param defaults to 'everyone' (see addRating), so it's
// never the fully-private case that skips this call elsewhere.
import { evaluateDuelCandidates } from '../services/duelsApi';

export default function CfinderResultCard({
  item, onOpenDetail, moodLabel,
  selectMode = false, selected = false, onToggleSelect, onLongPressCard, onDismissed,
}) {
  const colors = useThemeColors();
  const user = auth.currentUser;
  const [inWatchlist, setInWatchlist] = useState(!!item.inWatchlist);
  const [watchlistBusy, setWatchlistBusy] = useState(false);
  const [rateVisible, setRateVisible] = useState(false);
  const [rateChoiceVisible, setRateChoiceVisible] = useState(false);
  const [seasonModalVisible, setSeasonModalVisible] = useState(false);
  const [realSeasons, setRealSeasons] = useState(null);
  const [avgEpisodeMinutes, setAvgEpisodeMinutes] = useState(42);
  const [rated, setRated] = useState(false);
  const [submittingRating, setSubmittingRating] = useState(false);
  const [dismissing, setDismissing] = useState(false);

  const toggleWatchlist = async () => {
    if (!user || watchlistBusy) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setWatchlistBusy(true);
    try {
      const contentId = await ensureContentForTmdbItem(item, user.uid);
      if (inWatchlist) {
        await removeFromWatchlist(user.uid, contentId);
        setInWatchlist(false);
        recordWatchlistSizeChanged(user.uid, -1).catch(() => {});
      } else {
        await addToWatchlist(user.uid, { contentId, contentName: item.name, thumbnailUrl: item.posterUrl });
        setInWatchlist(true);
        recordWatchlistSizeChanged(user.uid, 1).catch(() => {});
      }
    } finally {
      setWatchlistBusy(false);
    }
  };

  const handleDismiss = async () => {
    if (!user || dismissing) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setDismissing(true);
    onDismissed?.(item.tmdbId); // optimistic, remove from the grid immediately
    dismissCfinderPicks(user.uid, [item.tmdbId]).catch(() => {});
  };

  // item.mediaType is already on hand here (Cfinder's results carry it
  // from TMDb directly, see mapBasic in services/tmdb.js), so unlike
  // ChatContentCard this doesn't need a content-doc read first. Not
  // gated on item.mediaType before checking, though, same reasoning as
  // the other two rating entry points: getTMDbSeasons safely returns
  // nothing for a real movie ID, so there's no upside to pre-filtering
  // and it removes one more place a wrong/missing mediaType could
  // silently skip the season option.
  const openRateFlow = async () => {
    try {
      const info = await getTMDbSeasonInfo(item.tmdbId);
      const seasons = info.seasons;
      if (seasons.length > 1) {
        setRealSeasons(seasons);
        setAvgEpisodeMinutes(info.avgEpisodeMinutes);
        setRateChoiceVisible(true);
        return;
      }
    } catch {
      // best-effort, falls through to the normal whole-show rate below
    }
    setRateVisible(true);
  };

  const submitFinalRating = async ({ stars, recommendPercent, seasonRatings }) => {
    if (!user || submittingRating) return;
    setSubmittingRating(true);
    try {
      const contentId = await ensureContentForTmdbItem(item, user.uid);
      // A show rated a few seasons at a time: which seasons, how long each is,
      // and so how much watch time this save counts (see seasonRatings.js).
      const seasonMeta = seasonRatings && realSeasons?.length ? buildSeasonMeta(realSeasons, avgEpisodeMinutes) : null;
      const merged = seasonMeta
        ? mergeSeasonRating({ oldRating: null, seasonRatings, seasonRuntimes: seasonMeta.seasonRuntimes, knownSeasons: seasonMeta.knownSeasons })
        : null;
      const partial = merged ? isPartialRating(merged) : false;
      const ratingRef = await addRating({
        contentId, userId: user.uid, userName: user.displayName || 'Someone', stars, recommendPercent,
        seasonRatings,
        ...(merged ? { knownSeasons: merged.knownSeasons, seasonRuntimes: merged.seasonRuntimes } : {}),
      });
      logActivity({
        type: 'rated', userId: user.uid, userName: user.displayName || 'Someone',
        contentId, contentName: item.name,
        extra: { stars, ...(partial ? { seasonLabel: formatSeasonLabel(ratedSeasonNumbers({ seasonRatings })) } : {}) },
      }).catch(() => {});
      const stats = await recordRatingAdded(user.uid, {
        contentId,
        stars, contentGenres: item.genres, contentYear: item.year ? Number(item.year) : null,
        wasFirstRatingOnContent: false, wasInWatchlist: inWatchlist, mediaType: item.mediaType,
        // Only the rated seasons' watch time when rated in part (a whole
        // title has no runtime on hand here, so it adds none, as before).
        ...(merged ? { runtimeMinutes: countedRuntimeMinutes(merged, 0), isPartial: partial } : {}),
      }).catch(() => null);
      if (stats) evaluateBadgeProgress(user.uid, stats).catch(() => {});
      recordCfinderFollowThrough(user.uid).then((s) => s && evaluateBadgeProgress(user.uid, s)).catch(() => {});
      if (!partial) evaluateDuelCandidates(contentId).catch(() => {});
      void ratingRef;
      setRated(true);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } finally {
      setSubmittingRating(false);
    }
  };

  return (
    <View style={{ width: '48%', marginBottom: 18, opacity: dismissing ? 0 : 1 }}>
      <MorphSource radius={14} poster={item.posterUrl} nativeImage>
      {(open) => (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => (selectMode ? onToggleSelect?.(item.tmdbId) : onOpenDetail(item, open))}
        onLongPress={() => onLongPressCard?.(item.tmdbId)}
        delayLongPress={350}
      >
        <View style={{ position: 'relative' }}>
          {item.posterUrl ? (
            <Image
              source={{ uri: item.posterUrl }}
              style={{ width: '100%', aspectRatio: 2 / 3, borderRadius: 14, backgroundColor: colors.surface }}
            />
          ) : (
            <View style={{ width: '100%', aspectRatio: 2 / 3, borderRadius: 14, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }}>
              <Info size={22} color={colors.textSecondary} />
            </View>
          )}
          {item.tmdbRating != null && (
            <View style={{ position: 'absolute', top: 6, right: 6 }}>
              <RatingBadge rating={item.tmdbRating} size="sm" />
            </View>
          )}
          {inWatchlist && (
            <View style={{
              position: 'absolute', bottom: 6, left: 6, flexDirection: 'row', alignItems: 'center', gap: SPACING.xs,
              backgroundColor: 'rgba(0,0,0,0.65)', borderRadius: RADIUS.pill, paddingVertical: 3, paddingHorizontal: SPACING.sm,
            }}>
              <BookmarkCheck size={11} color="#fff" />
              <Text style={{ color: '#fff', ...TYPOGRAPHY.tiny }}>On your list</Text>
            </View>
          )}
          {selectMode ? (
            <View style={{
              position: 'absolute', top: 6, left: 6, width: 24, height: 24, borderRadius: 12,
              alignItems: 'center', justifyContent: 'center', borderWidth: 1.5,
              backgroundColor: selected ? colors.primary : 'rgba(0,0,0,0.45)',
              borderColor: selected ? colors.primary : 'rgba(255,255,255,0.8)',
            }}>
              {selected && <Check size={14} color="#fff" />}
            </View>
          ) : (
            <TouchableOpacity
              onPress={handleDismiss}
              hitSlop={8}
              style={{
                position: 'absolute', top: 6, left: 6, width: 24, height: 24, borderRadius: 12,
                alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)',
              }}
            >
              <X size={13} color="#fff" />
            </TouchableOpacity>
          )}
        </View>

        <Text style={{ color: colors.text, ...TYPOGRAPHY.captionBold, marginTop: SPACING.sm }} numberOfLines={2}>
          {item.name}
        </Text>
        <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.micro, marginTop: 2 }}>
          {item.year || ''}{item.year && moodLabel ? ' · ' : ''}{moodLabel || ''}
        </Text>
      </TouchableOpacity>
      )}
      </MorphSource>

      {!selectMode && (
      <View style={{ flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.sm }}>
        <TouchableOpacity
          onPress={toggleWatchlist}
          disabled={watchlistBusy}
          activeOpacity={0.8}
          style={{
            flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.xs,
            borderRadius: RADIUS.sm, paddingVertical: SPACING.sm, borderWidth: 1,
            backgroundColor: inWatchlist ? colors.primary : colors.surface,
            borderColor: inWatchlist ? colors.primary : colors.border,
          }}
        >
          {watchlistBusy ? (
            <ActivityIndicator size="small" color={inWatchlist ? '#fff' : colors.textSecondary} />
          ) : (
            <>
              {inWatchlist ? <BookmarkCheck size={13} color="#fff" /> : <Bookmark size={13} color={colors.textSecondary} />}
              <Text style={{ ...TYPOGRAPHY.overline, textTransform: 'none', letterSpacing: 0, color: inWatchlist ? '#fff' : colors.textSecondary }} numberOfLines={1}>
                {inWatchlist ? 'Listed' : 'Watchlist'}
              </Text>
            </>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          onPress={openRateFlow}
          disabled={rated || submittingRating}
          activeOpacity={0.8}
          style={{
            flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.xs,
            borderRadius: RADIUS.sm, paddingVertical: SPACING.sm, borderWidth: 1,
            backgroundColor: rated ? `${colors.success}22` : colors.surface,
            borderColor: rated ? colors.success : colors.border,
          }}
        >
          {submittingRating ? (
            <ActivityIndicator size="small" color={colors.textSecondary} />
          ) : (
            <>
              <Star size={13} color={rated ? colors.success : colors.textSecondary} fill={rated ? colors.success : 'transparent'} />
              <Text style={{ ...TYPOGRAPHY.overline, textTransform: 'none', letterSpacing: 0, color: rated ? colors.success : colors.textSecondary }} numberOfLines={1}>
                {rated ? 'Rated' : 'Rate'}
              </Text>
            </>
          )}
        </TouchableOpacity>
      </View>
      )}

      <RateModal
        visible={rateVisible}
        initialRating={5.0}
        onCancel={() => setRateVisible(false)}
        onSubmit={(payload) => { setRateVisible(false); submitFinalRating(payload); }}
      />

      <RateChoiceModal
        visible={rateChoiceVisible}
        onWholeShow={() => { setRateChoiceVisible(false); setRateVisible(true); }}
        onPerSeason={() => { setRateChoiceVisible(false); setSeasonModalVisible(true); }}
        onCancel={() => setRateChoiceVisible(false)}
      />

      <SeasonRatingModal
        visible={seasonModalVisible}
        seasons={realSeasons}
        initialSeasonRatings={null}
        avgEpisodeMinutes={avgEpisodeMinutes}
        onSubmit={(payload) => { setSeasonModalVisible(false); submitFinalRating(payload); }}
        onCancel={() => setSeasonModalVisible(false)}
      />
    </View>
  );
}
