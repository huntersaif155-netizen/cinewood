import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Dimensions, BackHandler, Pressable, Animated as RNAnimated } from 'react-native';
import Animated, {
  useSharedValue, useAnimatedStyle, withSpring, withTiming, withDelay, Easing, runOnJS, Extrapolation, interpolate,
} from 'react-native-reanimated';
import { BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { Star, Share2, Bookmark, BookmarkCheck, ListPlus, Check } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, RADIUS } from '../theme/tokens';
import { auth } from '../services/firebase';
import NetInfo from '@react-native-community/netinfo';
import {
  addRating, logActivity, ensureContentDoc, getContentById, getContentByTmdbId, isInWatchlist,
  addToWatchlist, removeFromWatchlist, getMyRatedTitleKeys, ratedTitleKey,
  updateContentRuntime, updateContentTmdbRating, updateContentTmdbMeta,
} from '../services/db';
import {
  recordRatingAdded, recordWatchlistSizeChanged, evaluateBadgeProgress, checkAndRecordFranchiseCompletion,
} from '../services/badges';
import { evaluateDuelCandidates } from '../services/duelsApi';
import { checkAndResolvePrediction } from '../services/predictions';
import { enqueuePendingWrite } from '../services/offlineQueue';
import { computeRatingActivityXP } from '../data/badges';
import { getTMDbDetails, getCollectionMovieIds } from '../services/tmdb';
import {
  normalizeSeasons, buildSeasonMeta, mergeSeasonRating, ratedSeasonNumbers, isPartialRating, countedRuntimeMinutes,
  formatSeasonLabel,
} from '../services/seasonRatings';
import XPGainToast from './XPGainToast';
import PressScale from './PressScale';
import RateModal from './RateModal';
import RateChoiceModal from './RateChoiceModal';
import SeasonRatingModal from './SeasonRatingModal';
import AddToListSheet from '../screens/ContentDetailScreen/AddToListSheet';
import AttachToChatModal from '../screens/ContentDetailScreen/AttachToChatModal';

// ----------------------------------------------------------------------------
// Quick actions: hold a poster anywhere and it grows a little while the
// screen blurs behind it, with four actions underneath: Rate, Share to chat,
// Add to watchlist and Add to list.
//
// Like CardMorph, one <QuickActionsHost> is mounted once above every screen
// and cards open it through showQuickActions(). Cards do not need to know
// anything about it: MorphSource hands its children a second argument,
// `quick(item)`, which measures the card and calls showQuickActions().
//
// `item` is either a TMDb result ({ tmdbId, mediaType, name, year, posterUrl,
// genres, overview, tmdbRating }) or a title Cinewood already has
// ({ contentId, name, posterUrl, mediaType, year, genres }). A content doc is
// only created if the person actually picks an action that needs one.
// ----------------------------------------------------------------------------

let hostApi = null;
export function showQuickActions(payload) { hostApi?.show(payload); }

const ROW_H = 52;
const ACTION_COUNT = 4;
const MENU_PAD = 6;
const GAP = 14;
const SPRING = { damping: 19, stiffness: 230, mass: 0.9 };

const lerp = (a, b, t) => { 'worklet'; return a + (b - a) * t; };
const ramp = (t, a, b) => { 'worklet'; return Math.min(Math.max((t - a) / (b - a), 0), 1); };

function ActionRow({ index, icon: Icon, label, active, onPress, q, colors, last }) {
  const style = useAnimatedStyle(() => {
    const t = ramp(q.value, index * 0.1, index * 0.1 + 0.55);
    return { opacity: t, transform: [{ translateY: lerp(8, 0, t) }] };
  });
  return (
    <Animated.View style={style}>
      <PressScale
        onPress={onPress}
        scaleTo={0.97}
        style={[
          styles.row,
          !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
        ]}
      >
        <Icon size={20} color={active ? colors.primary : colors.text} fill={active && Icon === Star ? colors.primary : 'none'} />
        <Text style={{ ...TYPOGRAPHY.bodyBold, color: active ? colors.primary : colors.text, flex: 1 }}>{label}</Text>
      </PressScale>
    </Animated.View>
  );
}

export function QuickActionsHost({ navigationRef }) {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const [session, setSession] = useState(null); // { item, rect, radius, layout }
  const [status, setStatus] = useState({ rated: false, inWatchlist: false });
  const [toast, setToast] = useState(null);
  const toastAnim = useRef(new RNAnimated.Value(0)).current;
  const pendingAction = useRef(null);
  const itemRef = useRef(null);

  // Modals driven by the actions.
  const [rateVisible, setRateVisible] = useState(false);
  const [rateChoiceVisible, setRateChoiceVisible] = useState(false);
  const [seasonModalVisible, setSeasonModalVisible] = useState(false);
  const [seasonInfo, setSeasonInfo] = useState({ seasons: null, avg: 42 });
  const [shareContent, setShareContent] = useState(null);
  const [listContent, setListContent] = useState(null);
  const submittingRef = useRef(false);
  const detailsRef = useRef(null); // TMDb details of the title being rated
  const [xpGain, setXpGain] = useState(null);

  const p = useSharedValue(0);
  const q = useSharedValue(0);

  const flashToast = useCallback((message) => {
    setToast(message);
    toastAnim.setValue(0);
    RNAnimated.sequence([
      RNAnimated.timing(toastAnim, { toValue: 1, duration: 180, useNativeDriver: true }),
      RNAnimated.delay(1500),
      RNAnimated.timing(toastAnim, { toValue: 0, duration: 220, useNativeDriver: true }),
    ]).start(() => setToast(null));
  }, [toastAnim]);

  const show = useCallback(({ item, rect, radius = 10 }) => {
    if (!item || !rect || rect.w < 10 || session) return;
    const { width: W, height: H } = Dimensions.get('window');
    const aspect = rect.h / rect.w;
    const menuW = Math.min(250, W - 32);
    const menuH = ACTION_COUNT * ROW_H + MENU_PAD * 2;
    const topLimit = insets.top + 12;
    const bottomLimit = H - insets.bottom - 16;

    // "A bit bigger": 1.2x, but never so big the menu would not fit.
    let w = Math.min(rect.w * 1.2, W * 0.62);
    let h = w * aspect;
    const maxH = bottomLimit - topLimit - GAP - menuH;
    if (h > maxH) { h = maxH; w = h / aspect; }
    let x = rect.x + rect.w / 2 - w / 2;
    x = Math.min(Math.max(x, 16), W - 16 - w);
    let y = rect.y + rect.h / 2 - h / 2;
    if (y + h + GAP + menuH > bottomLimit) y = bottomLimit - menuH - GAP - h;
    if (y < topLimit) y = topLimit;
    const menuLeft = Math.min(Math.max(x + w / 2 - menuW / 2, 16), W - 16 - menuW);

    itemRef.current = item;
    setStatus({ rated: false, inWatchlist: false });
    setSession({
      item, rect, radius,
      layout: { x, y, w, h, menuLeft, menuTop: y + h + GAP, menuW, menuH },
    });
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    p.value = 0;
    q.value = 0;
    p.value = withSpring(1, SPRING);
    q.value = withDelay(90, withTiming(1, { duration: 320 }));
  }, [insets.top, insets.bottom, session, p, q]);

  useEffect(() => {
    hostApi = { show };
    return () => { hostApi = null; };
  }, [show]);

  // Find out (without creating anything) whether the title is already rated or
  // on the watchlist, so the rows read right.
  useEffect(() => {
    if (!session) return undefined;
    let cancelled = false;
    const uid = auth.currentUser?.uid;
    const { item } = session;
    if (!uid) return undefined;
    (async () => {
      try {
        let content = null;
        if (item.contentId) content = await getContentById(item.contentId);
        else if (item.tmdbId != null) content = await getContentByTmdbId(item.tmdbId, item.mediaType);
        if (!content || cancelled) return;
        const [watch, keys] = await Promise.all([
          isInWatchlist(uid, content.id).catch(() => false),
          getMyRatedTitleKeys(uid).catch(() => new Set()),
        ]);
        if (cancelled) return;
        const rated = keys.has(ratedTitleKey(content.mediaType, content.tmdbId)) || keys.has(`any:${content.tmdbId}`);
        setStatus({ rated, inWatchlist: !!watch });
      } catch {
        // rows just keep their default labels
      }
    })();
    return () => { cancelled = true; };
  }, [session]);

  const finishClose = useCallback(() => {
    setSession(null);
    const action = pendingAction.current;
    pendingAction.current = null;
    if (action) action();
  }, []);

  const close = useCallback((after) => {
    pendingAction.current = after || null;
    q.value = withTiming(0, { duration: 120 });
    p.value = withTiming(0, { duration: 240, easing: Easing.out(Easing.cubic) }, (finished) => {
      if (finished) runOnJS(finishClose)();
    });
  }, [p, q, finishClose]);

  useEffect(() => {
    if (!session) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true; });
    return () => sub.remove();
  }, [session, close]);

  // ---- resolving a content doc (only when an action needs one) --------------
  const resolveContent = async (item) => {
    const uid = auth.currentUser?.uid;
    if (item.contentId) {
      const doc = await getContentById(item.contentId);
      return doc ? { id: doc.id, doc } : null;
    }
    const doc = await ensureContentDoc({
      tmdbId: item.tmdbId,
      mediaType: item.mediaType || null,
      name: item.name,
      thumbnailUrl: item.posterUrl,
      year: item.year ? Number(item.year) : null,
      genres: item.genres || [],
      addedBy: uid,
      overview: item.overview || null,
      tmdbRating: item.tmdbRating ?? null,
    });
    if (doc._created && uid) {
      logActivity({
        type: 'added_content', userId: uid, userName: auth.currentUser?.displayName || 'Someone',
        contentId: doc.id, contentName: item.name,
      }).catch(() => {});
    }
    return { id: doc.id, doc };
  };

  // ---- actions --------------------------------------------------------------
  // Fills in what the detail screen lazily backfills the first time a title is
  // opened (runtime, TMDb rating, collection, director, popularity, keywords),
  // so a title rated from here counts exactly like one rated on its own screen:
  // the right watch hours and XP, and the same badge inputs.
  const enrichContent = async (doc, item) => {
    if (!doc?.tmdbId) return doc;
    let d = detailsRef.current;
    if (!d) {
      try { d = await getTMDbDetails(doc.tmdbId, doc.mediaType || item.mediaType || 'movie'); } catch { d = null; }
    }
    const next = { ...doc, mediaType: doc.mediaType || item.mediaType || null };
    if (!d) return next;
    if (!doc.runtimeMinutes && d.runtimeMinutes) {
      updateContentRuntime(doc.id, d.runtimeMinutes).catch(() => {});
      next.runtimeMinutes = d.runtimeMinutes;
    }
    if (doc.tmdbRating == null && d.tmdbRating != null) {
      updateContentTmdbRating(doc.id, d.tmdbRating).catch(() => {});
      next.tmdbRating = d.tmdbRating;
    }
    const needsCoreMeta = doc.collectionId == null && (d.collectionId != null || d.popularity != null);
    const needsKeywords = !doc.keywords?.length && d.keywords?.length;
    if (needsCoreMeta || needsKeywords) {
      const meta = {};
      if (needsCoreMeta) {
        meta.collectionId = d.collectionId;
        meta.collectionName = d.collectionName;
        meta.popularity = d.popularity;
        meta.voteCount = d.tmdbVotes;
        meta.releaseDate = d.releaseDate;
        meta.director = d.director;
      }
      if (needsKeywords) meta.keywords = d.keywords;
      updateContentTmdbMeta(doc.id, meta).catch(() => {});
      Object.assign(next, meta);
    }
    return next;
  };

  const doRate = async () => {
    const item = itemRef.current;
    const uid = auth.currentUser?.uid;
    if (!item || !uid) return;
    if (status.rated) {
      // Already rated: changing a rating (seasons, privacy, history) lives on
      // the detail screen.
      const resolved = await resolveContent(item).catch(() => null);
      if (resolved) navigationRef.navigate('ContentDetail', { contentId: resolved.id });
      return;
    }
    let tmdbId = item.tmdbId;
    let mediaType = item.mediaType || null;
    if (item.contentId) {
      const doc = await getContentById(item.contentId).catch(() => null);
      tmdbId = tmdbId ?? doc?.tmdbId;
      mediaType = mediaType || doc?.mediaType || null;
    }
    detailsRef.current = null;
    setSeasonInfo({ seasons: null, avg: 42 });
    try {
      if (tmdbId != null) {
        const details = await getTMDbDetails(tmdbId, mediaType || 'movie');
        detailsRef.current = details || null;
        const seasons = normalizeSeasons(details?.seasons);
        if (seasons.length > 1) {
          setSeasonInfo({ seasons, avg: details?.avgEpisodeMinutes || 42 });
          setRateChoiceVisible(true);
          return;
        }
      }
    } catch {
      // falls through to the plain whole-title rating
    }
    setRateVisible(true);
  };

  const submitQuickRating = async ({ stars, recommendPercent, seasonRatings, visibility, visibilityUserIds }) => {
    const item = itemRef.current;
    const user = auth.currentUser;
    if (!item || !user || submittingRef.current) return;
    submittingRef.current = true;
    const isFullyPrivate = visibility === 'none';
    const seasonMeta = seasonRatings && seasonInfo.seasons?.length ? buildSeasonMeta(seasonInfo.seasons, seasonInfo.avg) : null;
    const merged = seasonMeta
      ? mergeSeasonRating({ oldRating: null, seasonRatings, seasonRuntimes: seasonMeta.seasonRuntimes, knownSeasons: seasonMeta.knownSeasons })
      : null;
    const partialNow = merged ? isPartialRating(merged) : false;
    let contentId = null;
    try {
      const resolved = await resolveContent(item);
      if (!resolved) throw new Error('Title not found');
      contentId = resolved.id;
      const content = await enrichContent(resolved.doc, item);
      const ratedRuntimeMinutes = merged ? countedRuntimeMinutes(merged, content.runtimeMinutes) : content.runtimeMinutes;

      // The XP pill appears right away, with the same formula the write uses.
      // A fully private ("No one") rating counts toward nothing, XP included.
      if (!isFullyPrivate) {
        setXpGain({
          amount: computeRatingActivityXP({ mediaType: content.mediaType, runtimeMinutes: ratedRuntimeMinutes }),
          key: Date.now(),
        });
      }

      const wasFirstRatingOnContent = (content.ratingCount || 0) === 0;
      const wasInWatchlistAtSubmit = await isInWatchlist(user.uid, contentId).catch(() => false);
      // Every OTHER rater's average, for Hot Take / Contrarian (this person
      // has not rated yet, so they are not in the content doc's sum).
      const communityRatingsCount = content.ratingCount || 0;
      const communityAvgExcludingSelf = communityRatingsCount > 0 ? (content.ratingSum || 0) / communityRatingsCount : null;

      let badgeMeta = null;
      let predictionOutcome = null;
      if (!isFullyPrivate) {
        const [predictionResult, stats] = await Promise.all([
          partialNow ? Promise.resolve(null) : checkAndResolvePrediction(user.uid, contentId, stars).catch(() => null),
          recordRatingAdded(user.uid, {
            contentId,
            stars, contentGenres: content.genres, contentYear: content.year, wasFirstRatingOnContent, wasInWatchlist: wasInWatchlistAtSubmit,
            director: content.director, collectionId: content.collectionId,
            popularity: content.popularity, voteCount: content.voteCount, releaseDate: content.releaseDate,
            communityAvgExcludingSelf, communityRatingsCount,
            runtimeMinutes: ratedRuntimeMinutes, mediaType: content.mediaType, isPartial: partialNow,
          }).catch(() => null),
        ]);
        predictionOutcome = predictionResult;
        if (stats) {
          badgeMeta = stats._badgeMeta || null;
          evaluateBadgeProgress(user.uid, stats).catch(() => {});
        }
      }

      await Promise.all([
        addRating({
          contentId, userId: user.uid, userName: user.displayName || 'Someone', stars, recommendPercent,
          badgeMeta,
          predictedStars: predictionOutcome?.predicted ?? null,
          predictionCorrect: predictionOutcome?.isCorrect ?? null,
          seasonRatings,
          ...(merged ? { knownSeasons: merged.knownSeasons, seasonRuntimes: merged.seasonRuntimes } : {}),
          visibility, visibilityUserIds,
        }),
        ...(isFullyPrivate ? [] : [logActivity({
          type: 'rated', userId: user.uid, userName: user.displayName || 'Someone',
          contentId, contentName: content.name || item.name,
          extra: { stars, ...(partialNow ? { seasonLabel: formatSeasonLabel(ratedSeasonNumbers({ seasonRatings })) } : {}) },
          visibility, visibilityUserIds,
        })]),
      ]);

      if (!isFullyPrivate && !partialNow) evaluateDuelCandidates(contentId).catch(() => {});
      if (!isFullyPrivate && content.collectionId) {
        checkAndRecordFranchiseCompletion(user.uid, content.collectionId, getCollectionMovieIds).catch(() => {});
      }
      // Rated, so no longer "to watch": same cleanup as the detail screen.
      if (wasInWatchlistAtSubmit) {
        removeFromWatchlist(user.uid, contentId)
          .then(() => recordWatchlistSizeChanged(user.uid, -1).catch(() => {}))
          .catch(() => {});
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const base = partialNow ? `Rated ${formatSeasonLabel(ratedSeasonNumbers({ seasonRatings }))}` : `Rated ${Number(stars).toFixed(1)}`;
      flashToast(predictionOutcome
        ? `${base}. Your prediction was ${predictionOutcome.isCorrect ? 'spot on' : `off (you guessed ${predictionOutcome.predicted})`}`
        : base);
    } catch (err) {
      const netState = await NetInfo.fetch();
      const offline = netState.isConnected === false || netState.isInternetReachable === false;
      if (offline && contentId) {
        // Same as the detail screen: queue it so it syncs when back online.
        await enqueuePendingWrite({
          type: 'addRating',
          payload: {
            contentId, userId: user.uid, userName: user.displayName || 'Someone', stars, recommendPercent,
            ...(seasonRatings ? { seasonRatings, ...(seasonMeta || {}) } : {}),
          },
        }).catch(() => {});
        flashToast('Saved offline, will sync when you are back online');
      } else {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        flashToast("Couldn't save that rating");
      }
    } finally {
      submittingRef.current = false;
    }
  };

  const doShare = async () => {
    const item = itemRef.current;
    try {
      const resolved = await resolveContent(item);
      if (!resolved) return;
      const { id, doc } = resolved;
      setShareContent({
        contentId: id,
        name: doc?.name || item.name,
        thumbnailUrl: doc?.thumbnailUrl || item.posterUrl || null,
        year: doc?.year || (item.year ? Number(item.year) : null),
        genres: doc?.genres || item.genres || [],
        mediaType: doc?.mediaType || item.mediaType || null,
      });
    } catch {
      flashToast("Couldn't open sharing");
    }
  };

  const doWatchlist = async () => {
    const item = itemRef.current;
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    try {
      const resolved = await resolveContent(item);
      if (!resolved) return;
      const { id, doc } = resolved;
      if (status.inWatchlist) {
        await removeFromWatchlist(uid, id);
        recordWatchlistSizeChanged(uid, -1).catch(() => {});
        flashToast('Removed from watchlist');
      } else {
        await addToWatchlist(uid, { contentId: id, contentName: doc?.name || item.name, thumbnailUrl: doc?.thumbnailUrl || item.posterUrl });
        recordWatchlistSizeChanged(uid, 1).catch(() => {});
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        flashToast('Added to watchlist');
      }
    } catch {
      flashToast("Couldn't update your watchlist");
    }
  };

  const doList = async () => {
    const item = itemRef.current;
    try {
      const resolved = await resolveContent(item);
      if (!resolved) return;
      const { id, doc } = resolved;
      setListContent({
        id,
        name: doc?.name || item.name,
        thumbnailUrl: doc?.thumbnailUrl || item.posterUrl,
        mediaType: doc?.mediaType || item.mediaType,
        year: doc?.year || (item.year ? Number(item.year) : null),
      });
    } catch {
      flashToast("Couldn't open your lists");
    }
  };

  // ---- animated styles ------------------------------------------------------
  const layout = session?.layout;
  const rect = session?.rect;
  const radius = session?.radius ?? 10;

  const backdropStyle = useAnimatedStyle(() => ({ opacity: interpolate(p.value, [0, 0.6], [0, 1], Extrapolation.CLAMP) }));
  const posterStyle = useAnimatedStyle(() => {
    if (!layout || !rect) return {};
    const t = p.value;
    // Transforms only: animating width and height re-ran layout every frame,
    // which left the poster large and then snapping back on close.
    const scale = lerp(rect.w / layout.w, 1, t);
    return {
      opacity: ramp(t, 0, 0.12),
      borderRadius: lerp(radius, 14, Math.min(t, 1)) / scale,
      shadowOpacity: lerp(0, 0.45, Math.min(t, 1)),
      transform: [
        { translateX: lerp(rect.x + rect.w / 2 - (layout.x + layout.w / 2), 0, t) },
        { translateY: lerp(rect.y + rect.h / 2 - (layout.y + layout.h / 2), 0, t) },
        { scale },
      ],
    };
  });
  const menuStyle = useAnimatedStyle(() => ({
    opacity: ramp(q.value, 0, 0.5),
    transform: [{ translateY: lerp(-12, 0, q.value) }, { scale: lerp(0.94, 1, q.value) }],
  }));

  const rows = [
    { key: 'rate', icon: Star, label: status.rated ? 'Update your rating' : 'Rate', active: status.rated, run: doRate },
    { key: 'share', icon: Share2, label: 'Share to chat', run: doShare },
    {
      key: 'watchlist', icon: status.inWatchlist ? BookmarkCheck : Bookmark,
      label: status.inWatchlist ? 'Remove from watchlist' : 'Add to watchlist', active: status.inWatchlist, run: doWatchlist,
    },
    { key: 'list', icon: ListPlus, label: 'Add to list', run: doList },
  ];

  const user = auth.currentUser;

  return (
    <>
      {session && (
        <View style={styles.root} pointerEvents="box-none">
          <Animated.View style={[StyleSheet.absoluteFill, backdropStyle]}>
            <BlurView intensity={55} tint="dark" style={StyleSheet.absoluteFill} />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.30)' }]} />
          </Animated.View>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => close()} accessibilityLabel="Close menu" />

          <Animated.View pointerEvents="none" style={[styles.poster, { left: layout.x, top: layout.y, width: layout.w, height: layout.h }, posterStyle]}>
            {session.item.posterUrl ? (
              <Image
                source={{ uri: session.item.posterUrl }}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                cachePolicy="memory-disk"
                transition={0}
              />
            ) : (
              <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.surface }]} />
            )}
          </Animated.View>

          <Animated.View
            style={[
              styles.menu,
              { left: layout.menuLeft, top: layout.menuTop, width: layout.menuW, backgroundColor: colors.surface, borderColor: colors.surface },
              menuStyle,
            ]}
          >
            {rows.map((r, i) => (
              <ActionRow
                key={r.key}
                index={i}
                icon={r.icon}
                label={r.label}
                active={r.active}
                q={q}
                colors={colors}
                last={i === rows.length - 1}
                onPress={() => { Haptics.selectionAsync(); close(r.run); }}
              />
            ))}
          </Animated.View>
        </View>
      )}

      {toast && (
        <RNAnimated.View
          pointerEvents="none"
          style={[
            styles.toast,
            {
              bottom: insets.bottom + 90, backgroundColor: colors.surface, borderColor: colors.surface,
              opacity: toastAnim, transform: [{ translateY: toastAnim.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
            },
          ]}
        >
          <Check size={16} color={colors.success} />
          <Text style={{ ...TYPOGRAPHY.bodySmallBold, color: colors.text }}>{toast}</Text>
        </RNAnimated.View>
      )}

      <XPGainToast gain={xpGain} onDone={() => setXpGain(null)} />

      <RateModal
        visible={rateVisible}
        initialRating={5.0}
        onCancel={() => setRateVisible(false)}
        onSubmit={(payload) => { setRateVisible(false); submitQuickRating(payload); }}
      />
      <RateChoiceModal
        visible={rateChoiceVisible}
        onWholeShow={() => { setRateChoiceVisible(false); setRateVisible(true); }}
        onPerSeason={() => { setRateChoiceVisible(false); setSeasonModalVisible(true); }}
        onCancel={() => setRateChoiceVisible(false)}
      />
      <SeasonRatingModal
        visible={seasonModalVisible}
        seasons={seasonInfo.seasons}
        initialSeasonRatings={null}
        avgEpisodeMinutes={seasonInfo.avg}
        onSubmit={(payload) => { setSeasonModalVisible(false); submitQuickRating(payload); }}
        onCancel={() => setSeasonModalVisible(false)}
      />
      <AttachToChatModal
        visible={!!shareContent}
        onClose={() => setShareContent(null)}
        navigation={navigationRef}
        sender={user}
        content={shareContent || {}}
      />
      <AddToListSheet
        visible={!!listContent}
        onClose={() => setListContent(null)}
        content={listContent || {}}
        uid={user?.uid}
      />
    </>
  );
}

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFillObject, zIndex: 9999, elevation: 9999 },
  poster: {
    position: 'absolute', overflow: 'hidden',
    shadowColor: '#000', shadowOffset: { width: 0, height: 12 }, shadowRadius: 24, elevation: 16,
    backgroundColor: '#111',
  },
  menu: {
    position: 'absolute', borderRadius: 20, borderWidth: 1, paddingVertical: MENU_PAD, overflow: 'hidden',
    shadowColor: '#000', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.3, shadowRadius: 20, elevation: 14,
  },
  row: { height: ROW_H, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18 },
  toast: {
    position: 'absolute', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: 16, paddingVertical: 11, borderRadius: RADIUS.pill, borderWidth: 1,
    shadowColor: '#000', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.25, shadowRadius: 12, elevation: 12,
    zIndex: 10000,
  },
});
