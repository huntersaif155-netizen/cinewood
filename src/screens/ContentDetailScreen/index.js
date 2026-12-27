import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { auth } from '../../services/firebase';
import {
  View, Text, ScrollView, FlatList, TouchableOpacity, TextInput,
  StyleSheet, Alert, Animated, Platform, Modal, ActivityIndicator, RefreshControl,
  PanResponder, Dimensions, Linking, Pressable,
} from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import {
  User, Film, Hourglass, Star, ThumbsUp, ThumbsDown, MessageCircle, EyeOff, Eye, Pencil, Trash2,
  Users, Play, CheckSquare, Square, X,
  ChevronRight, Bookmark, ShieldCheck, Clock, Radio, Languages, ArrowUp, Calendar, Share2, Send,
  Tv, ListVideo, ExternalLink, ListPlus, Repeat, ArrowUpDown,
} from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { MotiView, AnimatePresence } from 'moti';
import { useThemeColors } from '../../theme/palette';
import { SPACING, RADIUS, DURATION, EASE, shadow, TYPOGRAPHY } from '../../theme/tokens';
import RatingBadge from '../../components/RatingBadge';
import RatingHistogram from '../../components/RatingHistogram';
import RateModal from '../../components/RateModal';
import RateChoiceModal from '../../components/RateChoiceModal';
import SeasonRatingModal from '../../components/SeasonRatingModal';
import AnimatedProgressBar from '../../components/AnimatedProgressBar';
import ShareCardModal from '../../components/ShareCardModal';
import ReactionPill from '../../components/ReactionPill';
import IconButton from '../../components/IconButton';
import PressScale from '../../components/PressScale';
import ContentDetailSkeleton, { SkeletonBlock, HERO_HEIGHT } from '../../components/ContentDetailSkeleton';
import { useHeaderHeight } from '@react-navigation/elements';
import { notifyDetailReady, reportHeaderHeight, playReturnMorph, forgetMorphReturn, canReturnMorph } from '../../components/CardMorph';
import { captureRef } from 'react-native-view-shot';
import BadgeToast from '../../components/BadgeToast';
import XPGainToast from '../../components/XPGainToast';
import {
  recordRatingAdded, recordRatingEdited, recordSeasonRatingProgress, recordRatingRemoved, recordReviewToggled,
  evaluateBadgeProgress, subscribeToBadgeActivity, checkAndRecordFranchiseCompletion,
  recomputeAndPersistBadgeStats,
  recordWatchlistSizeChanged,
} from '../../services/badges';
// Duels challenge detection, fire-and-forget off the rating-save path,
// same convention as every other post-rating side effect in this file
// (recordRatingAdded, logActivity, etc.). See services/duelsApi.js and
// the Worker's routes/candidates.js for what this actually evaluates.
import { evaluateDuelCandidates } from '../../services/duelsApi';
// Same formula recordRatingAdded uses server-side (services/badges.js) to
// increment activityXP, computed here too, client-side and synchronously,
// purely so the +XP toast can show the correct number the instant the
// rate button is tapped instead of waiting on that write's round trip.
import { computeRatingActivityXP } from '../../data/badges';
import { checkAndResolvePrediction, savePrediction, getPrediction } from '../../services/predictions';
import PredictionModal from '../../components/PredictionModal';
import SimpleToast from '../../components/SimpleToast';
import RecommendModal from '../../components/RecommendModal';
import FollowButton from '../../components/FollowButton';
import TrailerPlayerModal from '../../components/TrailerPlayerModal';

import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { enqueuePendingWrite } from '../../services/offlineQueue';
import {
  getContentById, getRatingsForContent, addRating, editRating, deleteRating, canViewRating,
  logActivity, addComment, getComments, toggleCommentReaction,
  addToWatchlist, removeFromWatchlist, isInWatchlist,
  ensureContentDoc, toggleReviewReaction, updateContentRuntime, updateContentTmdbRating,
  updateContentTmdbMeta,
  getFriends, followPerson, unfollowPerson, getFollowedPeople,
  notifyNewSeasonsToRate, getFollowedListsFeaturing,
  recordRewatch,
  undoRewatch,
  attachRatingBadgeMeta,
} from '../../services/db';
import { getTMDbDetails, genreIdForName, getCollectionMovieIds, getTMDbSeasonInfo, getWatchProviders } from '../../services/tmdb';
import {
  normalizeSeasons, buildSeasonMeta, mergeSeasonRating, ratedSeasonNumbers, unratedKnownSeasons,
  isPartialRating, countedRuntimeMinutes, formatSeasonLabel,
} from '../../services/seasonRatings';
import { getWatchRegion } from '../../services/watchRegion';
import { playLikeSound } from '../../services/sounds';
import KeyboardScreen from '../../components/KeyboardScreen';

// This screen used to be a single ~2400-line file. Split into this folder
// so each concern (data loading, one card component, styles) is its own
// short, independently-readable file, the main orchestration below is
// still substantial (it owns most of the screen's state and handlers) but
// no longer has five other components' worth of unrelated code mixed in.
import { spacing, radius, getTypography, LIGHTBOX_WIDTH, LIGHTBOX_HEIGHT, formatRatingTimeAgo } from './constants';
import styles from './styles';
import InfoPill from './InfoPill';
import LightboxPage from './LightboxPage';
import CastCard from './CastCard';
import RecommendationCard from './RecommendationCard';
import ReviewCard from './ReviewCard';
import PreviewPeek from './PreviewPeek';
import AddToListSheet from './AddToListSheet';
import AttachToChatModal from './AttachToChatModal';

// Alias kept so the body below (unchanged from before the split) can keep
// referring to PressableScale by that name in dozens of places instead of
// needing a large find/replace across the whole file.
const PressableScale = PressScale;

// Shared duration for the skeleton→real crossfades in the "top area"
// (info pills, tagline, TMDb/Group score row), kept as one named
// constant instead of three separate 220 literals so the haptic-timing
// effect below can compute exactly how long that handoff takes instead
// of guessing a number that could drift out of sync with the animations
// it's meant to follow.
const TOP_AREA_CROSSFADE_MS = 220;
const castKeyExtractor = (person) => String(person.id);
const galleryKeyExtractor = (item) => item.key;
const recommendationKeyExtractor = (item) => String(item.tmdbId);
const railLayout = (itemWidth) => (_data, index) => ({
  length: itemWidth,
  offset: spacing.lg + index * (itemWidth + spacing.sm),
  index,
});
const getCastItemLayout = railLayout(80);
const getGalleryItemLayout = railLayout(220);
const getRecommendationItemLayout = railLayout(110);

export default function ContentDetailScreen({ route, navigation }) {
  const colors = useThemeColors();
  const typography = useMemo(() => getTypography(colors), [colors]);
  const { contentId } = route.params;

  // Card-morph handoff (components/CardMorph.js). The overlay that grew out
  // of the tapped card is already showing this screen's skeleton; telling it
  // we've mounted lets it fade away, and reporting the real header height
  // lets the next morph end at exactly this screen's layout.
  const morphShotRef = useRef(null);
  let morphHeaderHeight = 0;
  try { morphHeaderHeight = useHeaderHeight(); } catch (e) { morphHeaderHeight = 0; }
  useEffect(() => { reportHeaderHeight(morphHeaderHeight); }, [morphHeaderHeight]);
  useEffect(() => {
    // Non-morph opens (e.g. a deep link, or any push that didn't grow out
    // of a tapped card) have no overlay waiting on this screen at all,
    // notifyDetailReady is a safe no-op for them (see detailReady's
    // `if (!expandedRef.current) return`), so it's fine to fire immediately.
    // A morph-opened screen instead waits for the hero-readiness effect
    // below, which fires once there's actually something to reveal.
    if (!route.params?.morph) notifyDetailReady(route.key);
    if (!route.params?.morph) return undefined;
    // The morph push used animation:'none'; restore the normal one so a back
    // that can't play the reverse morph still slides/fades like any screen.
    const t = setTimeout(() => navigation.setOptions({ animation: 'default' }), 150);
    return () => clearTimeout(t);
  }, []);
  // Coming back: shrink into the card this screen grew out of (reverse of the
  // opening morph). Takes over header-back and Android hardware back; it
  // silences the pop animation underneath, then re-dispatches the same back.
  useEffect(() => {
    const unsub = navigation.addListener('beforeRemove', (e) => {
      const type = e.data?.action?.type;
      if (type !== 'GO_BACK' && type !== 'POP') return;
      if (!navigation.isFocused()) return;
      if (!canReturnMorph(route.key)) return;
      e.preventDefault();
      const action = e.data.action;
      (async () => {
        // Picture of the screen as it is right now, the overlay shrinks from
        // this, so nothing visibly changes on the first frame of the reverse.
        let snapshot = null;
        try {
          snapshot = await captureRef(morphShotRef, { format: 'jpg', quality: 0.7, result: 'tmpfile' });
        } catch (err) { snapshot = null; }
        const handled = playReturnMorph(route.key, () => {
          navigation.setOptions({ animation: 'none' });
          setTimeout(() => navigation.dispatch(action), 40);
        }, snapshot);
        // Couldn't play it (e.g. another morph is mid-flight): just go back.
        if (!handled) navigation.dispatch(action);
      })();
    });
    return () => { unsub(); forgetMorphReturn(route.key); };
  }, [navigation, route.key]);
  const [content, setContent] = useState(null);
  const [ratings, setRatings] = useState([]);
  const [loadError, setLoadError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [editingRating, setEditingRating] = useState(false);
  const [rateChoiceVisible, setRateChoiceVisible] = useState(false);
  const [seasonModalVisible, setSeasonModalVisible] = useState(false);
  const [inWatchlist, setInWatchlist] = useState(false);
  const [watchlistLoading, setWatchlistLoading] = useState(false);
  const [newlyUnlockedBadges, setNewlyUnlockedBadges] = useState([]);
  const [upgradedBadges, setUpgradedBadges] = useState([]);
  const [predictionVisible, setPredictionVisible] = useState(false);
  const [hasPrediction, setHasPrediction] = useState(false);
  const [predictionOutcome, setPredictionOutcome] = useState(null); // resolved this session, see checkAndResolvePrediction call
  const [toast, setToast] = useState(null);
  const [xpGain, setXpGain] = useState(null);
  const [recommendVisible, setRecommendVisible] = useState(false);
  const [tmdbDetails, setTmdbDetails] = useState(null);
  // Tracks whether the TMDb enrichment call has *settled* (succeeded,
  // failed, or wasn't needed), used to hold the skeleton up until the
  // full page is ready, instead of flashing a half-built page first.
  const [tmdbReady, setTmdbReady] = useState(false);

  // A morph-opened screen only tells the overlay "you can fade away now"
  // once the hero is genuinely ready to be seen, not the instant this
  // component mounts, mounting happens well before tmdbDetails resolves,
  // and even once it does, expo-image's own transition={300} crossfade
  // takes a moment on top of that. Notifying on mount meant the overlay
  // could fade away mid-skeleton or mid-crossfade, which showed up as a
  // small, out-of-place flash during the handoff. The hero Image's own
  // onLoad/onError (further down) cover the "there's a backdrop" case;
  // this effect covers "there's genuinely no backdrop for this title"
  // (tmdbReady but no backdropUrl), which is its own valid final state,
  // not a loading one.
  //
  // This has to live here, right after the state it reads, and NOT after
  // the `if (!content) return <ContentDetailSkeleton />` further down,
  // a hook declared after that early return gets skipped entirely on
  // every render where content is still loading, which is a Rules-of-
  // Hooks violation (a component can't call a different number of hooks
  // on different renders). Every hook in this component has to run
  // unconditionally, in the same order, every single render.
  useEffect(() => {
    if (!route.params?.morph) return;
    if (tmdbDetails?.backdropUrl) return; // onLoad/onError on the Image itself handles this case
    if (tmdbReady) notifyDetailReady(route.key);
  }, [route.params?.morph, tmdbDetails?.backdropUrl, tmdbReady, route.key]);

  const [addingRecId, setAddingRecId] = useState(null);
  // Followed-people membership for the Cast row + director credit, one
  // fetch of the user's whole `following` list on mount (see
  // getFollowedPeople in db.js), checked client-side per cast card,
  // instead of a getDoc per cast member.
  const [followedPersonIds, setFollowedPersonIds] = useState(new Set());
  const [followBusyPersonId, setFollowBusyPersonId] = useState(null);

  const [lightboxIndex, setLightboxIndex] = useState(null);
  const [lightboxZoomed, setLightboxZoomed] = useState(false);
  const lightboxScrollRef = useRef(null);
  // Jumps the pager to the tapped photo when the lightbox opens. Only
  // depends on whether it's open (not on lightboxIndex itself), so this
  // doesn't fight the ScrollView while the user is swiping between photos,
  // it only runs once, on open.
  useEffect(() => {
    if (lightboxIndex !== null) {
      requestAnimationFrame(() => {
        lightboxScrollRef.current?.scrollTo({ x: lightboxIndex * LIGHTBOX_WIDTH, animated: false });
      });
    }
  }, [lightboxIndex !== null]); // eslint-disable-line react-hooks/exhaustive-deps
  const [trailerVisible, setTrailerVisible] = useState(false);
  const [friendIds, setFriendIds] = useState(new Set());
  const [friendsMap, setFriendsMap] = useState(new Map());
  const [reviewFilter, setReviewFilter] = useState('all'); // 'all' | 'friends'
  const [hideSpoilers, setHideSpoilers] = useState(true);
  const [shareCardVisible, setShareCardVisible] = useState(false);
  // Review sort, defaults to most-liked (per brief), switchable to
  // Newest/Highest/Lowest via the sort chip next to the existing filters.
  const [reviewSort, setReviewSort] = useState('liked'); // 'liked' | 'newest' | 'highest' | 'lowest'
  const [sortMenuOpen, setSortMenuOpen] = useState(false);

  // Long-press "peek" preview, shared between cast cards and recommendation
  // cards (see PreviewPeek.js). One bit of state instead of two, since only
  // one peek can ever be open at a time.
  const [previewVisible, setPreviewVisible] = useState(false);
  const [previewKind, setPreviewKind] = useState(null); // 'person' | 'title'
  const [previewRaw, setPreviewRaw] = useState(null); // original person/item, for the "View" button
  const openCastPreview = useCallback((person) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setPreviewKind('person');
    setPreviewRaw(person);
    setPreviewVisible(true);
  }, []);
  const openRecPreview = useCallback((item) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setPreviewKind('title');
    setPreviewRaw(item);
    setPreviewVisible(true);
  }, []);
  const previewData = useMemo(() => {
    if (!previewRaw) return null;
    return previewKind === 'person'
      ? { name: previewRaw.name, imageUrl: previewRaw.profileUrl, subtitle: previewRaw.character, personId: previewRaw.id }
      : { name: previewRaw.name, imageUrl: previewRaw.posterUrl, rating: previewRaw.tmdbRating, overview: previewRaw.overview };
  }, [previewRaw, previewKind]);

  // Add-to-list quick sheet
  const [addToListVisible, setAddToListVisible] = useState(false);
  const [attachToChatVisible, setAttachToChatVisible] = useState(false);

  // Rewatch tracking, local optimistic count backed by myRating.rewatchCount
  // once it exists on the rating doc (see recordRewatch note on the import
  // above). Falls back to 0 until then.
  const [rewatchBusy, setRewatchBusy] = useState(false);
  const [localRewatchCount, setLocalRewatchCount] = useState(null);
  // Rate-button press state, drives the Moti spring below instead of a
  // hand-rolled Animated.Value, per the "use ready-made animation libraries"
  // note: less code, same result.
  const [ratePressed, setRatePressed] = useState(false);

  // Animations
  const heroOpacity = useRef(new Animated.Value(0)).current;
  const heroScale = useRef(new Animated.Value(1.04)).current;
  // Driven by the main ScrollView's onScroll below (native driver, so this
  // costs nothing on the JS thread), powers the hero parallax/zoom as the
  // page scrolls, independent of the one-time entrance animation above.
  const scrollY = useRef(new Animated.Value(0)).current;
  const heroBurstScale = useRef(new Animated.Value(0.45)).current;
  const heroBurstOpacity = useRef(new Animated.Value(0)).current;
  const heroBurstRunRef = useRef(0);
  // Small pop on the watchlist bookmark icon whenever it's toggled, instead
  // of the fill just snapping between states.
  const bookmarkScale = useRef(new Animated.Value(1)).current;
  const watchlistMutationRef = useRef(false);
  // Double-tap-to-watchlist, Instagram-style: double-tapping the hero image
  // always shows the bookmark burst, but only actually adds to the
  // watchlist (never removes) so a stray double-tap can't undo something
  // on purpose. Removal still only happens via the explicit bookmark button.
  const heroLastTapRef = useRef(0);
  const [heroBurstPosition, setHeroBurstPosition] = useState(null);
  useEffect(() => () => {
    heroBurstRunRef.current += 1;
    heroBurstScale.stopAnimation();
    heroBurstOpacity.stopAnimation();
  }, [heroBurstOpacity, heroBurstScale]);
  // Drives the staggered reveal of the cast row and recommendations row
  // once tmdbReady flips, a single value, with each card's own
  // opacity/translateY interpolated from a slightly offset range of it
  // (see castRevealStyle/recRevealStyle below), rather than one
  // Animated.Value per card.
  const tmdbRevealProgress = useRef(new Animated.Value(0)).current;
  // Per-index opacity/translateY slice of the single tmdbRevealProgress
  // value above, capped delay so a long cast list doesn't leave the last
  // few cards waiting a long time to appear.
  const staggerStyle = useCallback((index) => {
    const delay = Math.min(index * 0.08, 0.4);
    return {
      opacity: tmdbRevealProgress.interpolate({
        inputRange: [delay, delay + 0.3], outputRange: [0, 1], extrapolate: 'clamp',
      }),
      transform: [{
        translateY: tmdbRevealProgress.interpolate({
          inputRange: [delay, delay + 0.3], outputRange: [16, 0], extrapolate: 'clamp',
        }),
      }],
    };
  }, [tmdbRevealProgress]);
  // Fade-in for the error/retry state (see the `if (!content)` branch below).
  const errorOpacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (loadError) {
      errorOpacity.setValue(0);
      Animated.timing(errorOpacity, { toValue: 1, duration: DURATION.modal, easing: EASE.standard, useNativeDriver: true }).start();
    }
  }, [loadError]); // eslint-disable-line react-hooks/exhaustive-deps
  const bodyOpacity = useRef(new Animated.Value(0)).current;
  const bodySlide = useRef(new Animated.Value(28)).current;

  // Lightbox gestures (swipe between photos, pinch/double-tap to zoom, tap
  // or swipe-down to dismiss) are now handled by react-native-image-zoom-
  // viewer instead of a hand-rolled PanResponder, see the Modal below.
  // That PanResponder only ever covered swipe-to-navigate + tap-to-dismiss;
  // pinch-zoom wasn't possible to bolt onto it without effectively
  // reimplementing this library, so this is a replacement, not an addition.

  const user = auth.currentUser;

  useEffect(() => {
    if (!user?.uid) return;
    getFollowedPeople(user.uid)
      .then((people) => setFollowedPersonIds(new Set(people.map((p) => p.personId))))
      .catch(() => {});
  }, [user?.uid]);

  const toggleFollowPerson = useCallback(async (person, department) => {
    if (!user?.uid || followBusyPersonId) return;
    const personId = String(person.id);
    const willFollow = !followedPersonIds.has(personId);
    setFollowBusyPersonId(personId);
    setFollowedPersonIds((prev) => {
      const next = new Set(prev);
      willFollow ? next.add(personId) : next.delete(personId);
      return next;
    });
    try {
      if (willFollow) {
        await followPerson(user.uid, { personId, name: person.name, profileUrl: person.profileUrl, department });
      } else {
        await unfollowPerson(user.uid, personId);
      }
    } catch {
      setFollowedPersonIds((prev) => {
        const next = new Set(prev);
        willFollow ? next.delete(personId) : next.add(personId);
        return next;
      });
    } finally {
      setFollowBusyPersonId(null);
    }
  }, [user?.uid, followBusyPersonId, followedPersonIds]);

  // Memoized so these recompute only when their actual inputs change,
  // ratings/friendIds/filters, instead of on every render this screen
  // (1200+ lines, lots of local state) triggers.
  const myRating = useMemo(
    () => ratings.find((r) => r.userId === user?.uid),
    [ratings, user?.uid]
  );
  // Movie Psychic result, "how close were you" message shown under "Your
  // rating". Prefers this session's freshly-resolved outcome (available
  // instantly, before the follow-up write that persists it even lands),
  // falling back to what's already stored on the rating doc from a past
  // session. Never shown before an actual rating exists (see the
  // conditional render below), a prediction alone never surfaces this.
  const predictionMessage = useMemo(() => {
    if (!myRating) return null;
    const predicted = predictionOutcome?.predicted ?? myRating.predictedStars;
    if (predicted == null) return null;
    const actual = myRating.stars;
    const gap = Math.abs(predicted - actual);
    if (gap === 0) return `🎯 Nailed it. You predicted ${predicted} and rated it exactly that.`;
    if (gap <= 1) return `🔮 So close! You predicted ${predicted}, ended up rating it ${actual}.`;
    if (gap <= 3) return `Not quite. You predicted ${predicted} but rated it ${actual}.`;
    return `😅 Way off. You predicted ${predicted}, but rated it ${actual}.`;
  }, [myRating?.id, myRating?.stars, myRating?.predictedStars, predictionOutcome]);
  const filteredRatings = useMemo(() => {
    const base = ratings.filter((r) => {
      // A rating with no review text isn't a review, it just contributes
      // to the score. Showing it as a blank card in the Reviews list was
      // the bug; the one exception is the viewer's own rating, which still
      // needs to appear here so the "+ Write a review" prompt has
      // somewhere to live.
      if (!(r.review && r.review.trim()) && r.userId !== user?.uid) return false;
      if (reviewFilter === 'friends' && !friendIds.has(r.userId) && r.userId !== user?.uid) return false;
      if (hideSpoilers && r.spoiler && r.review) return false;
      return true;
    });
    const sorted = [...base];
    switch (reviewSort) {
      case 'newest':
        sorted.sort((a, b) => (b.createdAt?.toMillis?.() ?? b.createdAt ?? 0) - (a.createdAt?.toMillis?.() ?? a.createdAt ?? 0));
        break;
      case 'highest':
        sorted.sort((a, b) => b.stars - a.stars);
        break;
      case 'lowest':
        sorted.sort((a, b) => a.stars - b.stars);
        break;
      case 'liked':
      default:
        sorted.sort((a, b) => (b.likedBy?.length || 0) - (a.likedBy?.length || 0));
        break;
    }
    return sorted;
  }, [ratings, reviewFilter, friendIds, hideSpoilers, reviewSort, user?.uid]);
  // Reviews render 10 at a time behind a "Load more" button, a popular
  // title's full rating list was mounting (and keeping mounted) every
  // ReviewCard at once, each with its own local state. Resets whenever the
  // visible set actually changes shape (switching filters), not on every
  // ratings update, so submitting your own rating doesn't collapse a list
  // you'd already expanded.
  const [visibleReviewCount, setVisibleReviewCount] = useState(10);
  useEffect(() => { setVisibleReviewCount(10); }, [reviewFilter, hideSpoilers, reviewSort]);
  const visibleRatings = useMemo(
    () => filteredRatings.slice(0, visibleReviewCount),
    [filteredRatings, visibleReviewCount]
  );
  const avgStars = useMemo(
    () => (ratings.length
      ? parseFloat((ratings.reduce((sum, r) => sum + r.stars, 0) / ratings.length).toFixed(1))
      : null),
    [ratings]
  );

  // Was a 450ms hero fade THEN a 400ms body fade, sequenced, ~830ms before
  // the screen fully settled, on the single most frequent navigation in the
  // app (every poster tap). Now a single parallel fade capped at
  // DURATION.modal (250ms): everything appears together, fast.
  const animateIn = useCallback(() => {
    Animated.parallel([
      Animated.timing(heroOpacity, { toValue: 1, duration: DURATION.modal, easing: EASE.standard, useNativeDriver: true }),
      Animated.timing(heroScale, { toValue: 1, duration: DURATION.modal, easing: EASE.standard, useNativeDriver: true }),
      Animated.timing(bodyOpacity, { toValue: 1, duration: DURATION.modal, easing: EASE.standard, useNativeDriver: true }),
      Animated.timing(bodySlide, { toValue: 0, duration: DURATION.modal, easing: EASE.standard, useNativeDriver: true }),
    ]).start();
  }, []);

  // Fast path, content doc + ratings + watchlist status. This is what
  // reruns after every write on this screen (rating added/edited/removed,
  // a review saved) via `reload` below. Deliberately does NOT touch TMDb,
  // see enrichWithTmdb, so editing your own review text no longer fires a
  // redundant TMDb network round trip every time.
  const loadCore = useCallback(async () => {
    try {
      const [c, r, wl] = await Promise.all([
        getContentById(contentId),
        getRatingsForContent(contentId),
        user ? isInWatchlist(user.uid, contentId) : Promise.resolve(false),
      ]);
      // Some saved titles store genres as TMDb {id, name} objects. The screen expects plain names.
      setContent(c?.genres ? { ...c, genres: c.genres.map((g) => g?.name ?? g).filter(Boolean) } : c);
      // Hide whatever this viewer isn't allowed to see per each rating's
      // own Privacy setting (see RatingPrivacyScreen.js / canViewRating in
      // services/db.js), canViewRating always keeps the viewer's own
      // rating regardless, so `myRating` below is unaffected.
      setRatings(user ? r.filter((x) => canViewRating(x, user.uid)) : r.filter((x) => (x.visibility || 'everyone') === 'everyone'));
      setInWatchlist(wl);
      setLoadError(null);

      // Only worth checking while there's no rating yet AND no result to
      // show, once either exists, the button/message below already covers
      // it without needing this doc at all.
      const myExistingRating = user ? r.find((x) => x.userId === user.uid) : null;
      if (user?.uid && !myExistingRating) {
        getPrediction(user.uid, contentId).then((p) => setHasPrediction(!!p)).catch(() => {});
      } else {
        setHasPrediction(false);
      }
      return c;
    } catch (err) {
      // Only surface a blocking error state on the *first* load, when
      // there's nothing on screen yet, a failed reload after a write
      // (rating/review edit) shouldn't yank away content that's already
      // showing, so it's swallowed there (see `reload` below) instead.
      setLoadError(err);
      throw err;
    }
  }, [contentId, user?.uid]);

  // Slow path, TMDb enrichment (cast, gallery, seasons, tagline,
  // recommendations, plus the lazy Firestore backfill of runtime/rating/
  // collection metadata). Runs once per contentId, not on every reload,
  // this used to live inside `load()` itself, so every rating submit,
  // rating removal, and review edit on this screen silently re-fetched the
  // *entire* TMDb payload again even though none of that data could have
  // changed.
  const enrichWithTmdb = useCallback((c) => {
    if (!c?.tmdbId) { setTmdbReady(true); return; }
    getTMDbDetails(c.tmdbId, c.mediaType || 'movie')
      .then((d) => {
        if (!d) return;
        setTmdbDetails(d);
        if (!c.runtimeMinutes && d.runtimeMinutes) {
          updateContentRuntime(c.id, d.runtimeMinutes).catch(() => {});
          setContent((prev) => (prev ? { ...prev, runtimeMinutes: d.runtimeMinutes } : prev));
        }
        if (c.tmdbRating == null && d.tmdbRating != null) {
          updateContentTmdbRating(c.id, d.tmdbRating).catch(() => {});
          setContent((prev) => (prev ? { ...prev, tmdbRating: d.tmdbRating } : prev));
        }
        // v2 badge metadata, same lazy backfill-on-view pattern as
        // runtime/rating above, only written once per field. Split into
        // its own condition per field-group rather than one big
        // collectionId-gated block: `keywords` is a newer addition than
        // collectionId/director, so a title backfilled before it existed
        // would otherwise never pick it up just because collectionId was
        // already set.
        const needsCoreMeta = c.collectionId == null && (d.collectionId != null || d.popularity != null);
        const needsKeywords = !c.keywords?.length && d.keywords?.length;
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
          updateContentTmdbMeta(c.id, meta).catch(() => {});
          setContent((prev) => (prev ? { ...prev, ...meta, keywords: needsKeywords ? d.keywords.map((k) => k.name) : prev.keywords } : prev));
        }
      })
      .catch(() => {})
      // Settles the skeleton either way, a failed/slow TMDb call should
      // never leave the user stuck looking at placeholders forever.
      .finally(() => {
        setTmdbReady(true);
        Animated.timing(tmdbRevealProgress, {
          toValue: 1, duration: 500, easing: EASE.standard, useNativeDriver: true,
        }).start();
      });
  }, []);

  // Used after any write on this screen (rating submitted/removed, review
  // edited). Errors are swallowed here on purpose, content is already on
  // screen at this point, so a flaky reload should leave it as-is rather
  // than dropping into the blocking error state below.
  const reload = useCallback(() => loadCore().catch(() => {}), [loadCore]);

  useEffect(() => {
    let cancelled = false;
    loadCore()
      .then((c) => { if (!cancelled) enrichWithTmdb(c); })
      .catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentId]);

  const onPullToRefresh = useCallback(async () => {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  }, [reload]);

  // Fires the hero/body fade-in as soon as `content` is ready, matching
  // the skeleton gate above, which now only waits on `content` too. This
  // used to also wait on tmdbReady, which meant the real screen rendered
  // (past the skeleton gate) but sat invisible at opacity 0 until the
  // slower TMDb call finished, the opposite of independent loading: it
  // silently blocked the whole page a second time, just further down.
  // Sections that still need tmdbReady (score card, cast, gallery) handle
  // their own reveal individually now, this effect no longer needs to
  // know about tmdbReady at all.
  useEffect(() => {
    if (content) animateIn();
  }, [content, animateIn]);

  // Haptic tick once the whole "top area" (info pills, cert, runtime or
  // season/episode count for a show, the tagline, and the TMDb/Group
  // score row) has actually finished settling on screen, not the instant
  // the fetch resolves. tmdbReady flipping true is when the data
  // *arrives*, but the pills/tagline/score row still have to crossfade
  // out of their skeletons (see the exitBeforeEnter note on those
  // AnimatePresence blocks above, exit finishes, then the real content
  // fades in) before what's on screen actually matches what just loaded.
  // Firing on tmdbReady itself made the tick land visibly before the
  // content it's supposed to celebrate had appeared. Only fires once per
  // content, and only if a score actually ends up shown (nothing fires
  // for titles TMDb has no rating for).
  const scoreHapticFiredRef = useRef(false);
  useEffect(() => { scoreHapticFiredRef.current = false; }, [contentId]);
  useEffect(() => {
    if (!tmdbReady || scoreHapticFiredRef.current) return;
    const rating = tmdbDetails?.tmdbRating ?? content?.tmdbRating;
    if (rating == null) return;
    scoreHapticFiredRef.current = true;
    // exitBeforeEnter makes the skeleton's exit and the real content's
    // enter run one after the other rather than overlapping, so the top
    // area isn't visually settled until both have played out.
    const settleTimer = setTimeout(() => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }, TOP_AREA_CROSSFADE_MS * 2);
    return () => clearTimeout(settleTimer);
  }, [tmdbReady, tmdbDetails?.tmdbRating, content?.tmdbRating]);

  useEffect(() => {
    if (!user) return;
    getFriends(user.uid).then((fr) => {
      setFriendIds(new Set(fr.map((f) => f.id)));
      setFriendsMap(new Map(fr.map((f) => [f.id, f])));
    });
  }, [user]);

  // Friends who watched, cross-references the ratings already loaded for
  // this title against the viewer's friend list already loaded above, so
  // it's free (no extra fetch): just two lists we already have, joined.
  const friendsWhoRated = useMemo(() => {
    return ratings
      .filter((r) => friendIds.has(r.userId))
      .map((r) => ({ userId: r.userId, name: friendsMap.get(r.userId)?.name || r.userName, photoURL: friendsMap.get(r.userId)?.photoURL || null, stars: r.stars }));
  }, [ratings, friendIds, friendsMap]);

  // Any badge activity from this screen, the main rating flow below, but
  // also review edits inside the nested ReviewCard component, routes
  // through here instead of being prop-drilled, so both surfaces feed the
  // same unlock/upgrade modals. Plain progress (no unlock/upgrade) is
  // intentionally ignored here, no toast for "still working toward it."
  useEffect(() => {
    const unsubscribe = subscribeToBadgeActivity(({ newlyUnlocked, upgraded }) => {
      if (newlyUnlocked?.length) {
        setNewlyUnlockedBadges((prev) => [...prev, ...newlyUnlocked]);
      }
      if (upgraded?.length) {
        setUpgradedBadges((prev) => [...prev, ...upgraded]);
      }
    });
    return unsubscribe;
  }, []);

  // Real seasons only, TMDb's "Specials" (season_number 0) isn't part of
  // the show's story and averaging it in would misrepresent the rating.
  // Sourced from tmdbDetails when it's already loaded (the common case,
  // by the time someone reads the page and decides to rate, it usually
  // has), with realSeasons kept only as that immediate/synchronous
  // reflection for other parts of the screen; openRateFlow below does its
  // own fresh, guaranteed-present check rather than trusting this alone.
  // normalizeSeasons accepts the camelCase season objects getTMDbDetails builds
  // (this used to read s.season_number straight off them, which they do not
  // have, so this list was always empty) and also drops empty and unaired
  // seasons, which could never be rated and would block a show from ever
  // counting as finished.
  const realSeasons = useMemo(() => normalizeSeasons(tmdbDetails?.seasons), [tmdbDetails?.seasons]);

  // New-seasons-to-rate detection, a show rated per-season can pick up
  // more seasons over time. ratedSeasonCount comes straight from the
  // existing rating itself (Object.keys of its seasonRatings), not a
  // separately-stored counter, so there's nothing that can drift out of
  // sync with it.
  const ratedSeasonNumberList = useMemo(() => ratedSeasonNumbers(myRating), [myRating]);
  // Seasons not rated yet: the ones skipped on purpose (a partial rating) plus
  // any that aired since. This is what the season editor opens on.
  const newSeasonNumbers = useMemo(() => {
    if (!ratedSeasonNumberList.length || !realSeasons.length) return [];
    const ratedSet = new Set(ratedSeasonNumberList);
    return realSeasons.map((s) => s.season_number).filter((n) => !ratedSet.has(n));
  }, [ratedSeasonNumberList, realSeasons]);
  // Only the seasons that aired AFTER the person rated. These (and nothing the
  // person chose to skip) drive the "new season is out" line and its in-app
  // notification, so skipping a season never starts nagging.
  const airedSinceRatingNumbers = useMemo(() => {
    if (!ratedSeasonNumberList.length || !realSeasons.length) return [];
    const known = new Set(Array.isArray(myRating?.knownSeasons) ? myRating.knownSeasons.map(Number) : ratedSeasonNumberList);
    ratedSeasonNumberList.forEach((n) => known.add(n));
    return realSeasons.map((s) => s.season_number).filter((n) => !known.has(n));
  }, [ratedSeasonNumberList, realSeasons, myRating?.knownSeasons]);
  // Seasons the person started with and has not rated yet (empty unless the
  // show is only partly rated).
  const skippedSeasonNumbers = useMemo(() => unratedKnownSeasons(myRating), [myRating]);

  // First-time explainer for the nudge below, shown once, ever, across the
  // whole app (not once per show). After that, later shows that need the
  // nudge just get the short line with no re-explaining.
  const SEASON_EXPLAINER_KEY = 'seenSeasonUpdateExplainer';
  const [showSeasonExplainer, setShowSeasonExplainer] = useState(false);
  useEffect(() => {
    if (airedSinceRatingNumbers.length === 0) return;
    let cancelled = false;
    AsyncStorage.getItem(SEASON_EXPLAINER_KEY).then((seen) => {
      if (!cancelled && !seen) setShowSeasonExplainer(true);
    }).catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [airedSinceRatingNumbers.length > 0]);
  const dismissSeasonExplainer = () => {
    setShowSeasonExplainer(false);
    AsyncStorage.setItem(SEASON_EXPLAINER_KEY, '1').catch(() => {});
  };

  // Logs an in-app notification the moment a genuine gap is visible (once
  // per screen visit, seasonNotifySentRef, plus deduped server-side in
  // notifyNewSeasonsToRate itself, so revisiting this show later doesn't
  // pile up duplicates). Gated on tmdbReady so this only runs once
  // realSeasons reflects TMDb's actual season list rather than the empty
  // array it starts as.
  const seasonNotifySentRef = useRef(false);
  useEffect(() => {
    if (!tmdbReady || !user?.uid || seasonNotifySentRef.current) return;
    if (airedSinceRatingNumbers.length > 0 && ratedSeasonNumberList.length > 0) {
      seasonNotifySentRef.current = true;
      notifyNewSeasonsToRate(user.uid, {
        contentId,
        contentName: content?.name,
        ratedSeasonCount: ratedSeasonNumberList.length,
        currentSeasonCount: realSeasons.length,
      }).catch(() => {});
    }
  }, [tmdbReady, airedSinceRatingNumbers.length, ratedSeasonNumberList.length, user?.uid, contentId, content?.name]);

  // Where to watch, a separate call from the main TMDb enrichment above
  // (different endpoint), fetched once content.tmdbId is known rather than
  // gated on tmdbReady, so it doesn't wait on cast/gallery/recommendations
  // to resolve first. Region comes from Settings (defaults to US there
  // until the user picks one); null on any failure, see getWatchProviders
  //, so this section just doesn't render rather than showing an error for
  // what's a nice-to-have.
  const [watchProviders, setWatchProviders] = useState(null);
  useEffect(() => {
    if (!content?.tmdbId) return;
    let cancelled = false;
    getWatchRegion().then((region) =>
      getWatchProviders(content.tmdbId, content.mediaType || 'movie', region).then((data) => {
        if (!cancelled) setWatchProviders(data);
      })
    ).catch(() => {});
    return () => { cancelled = true; };
  }, [content?.tmdbId, content?.mediaType]);

  // Featured in lists you follow, each followed list already carries its
  // own `items` array (see getFollowedListsFeaturing in db.js), so this is
  // one read of a page of lists, not a read per list.
  const [featuredInLists, setFeaturedInLists] = useState([]);
  useEffect(() => {
    if (!user?.uid || !contentId) return;
    let cancelled = false;
    getFollowedListsFeaturing(user.uid, contentId).then((lists) => {
      if (!cancelled) setFeaturedInLists(lists);
    }).catch((err) => {
      // Was a silent no-op, the most likely failure here is a missing
      // Firestore composite index on the `followers` collection group
      // (userId ASC, at DESC), which Firestore doesn't auto-create. That
      // error includes a direct link to create it in the console; logging
      // it is the fastest way to actually see that link instead of this
      // section just quietly never appearing.
      console.warn('[ContentDetail] Featured-in-lists fetch failed:', err?.message || err);
    });
    return () => { cancelled = true; };
  }, [user?.uid, contentId]);

  // Next-episode countdown, straight off tmdbDetails, no extra fetch (see
  // nextEpisodeToAir in tmdb.js's getTMDbDetails).
  const nextEpisodeDaysAway = useMemo(() => {
    const airDate = tmdbDetails?.nextEpisodeToAir?.airDate;
    if (!airDate) return null;
    const days = Math.ceil((new Date(airDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
    return days;
  }, [tmdbDetails?.nextEpisodeToAir?.airDate]);

  // Entry point for both the "Rate" and "Change" buttons. A show that was
  // already rated per-season goes straight back into that editor on
  // "Change", that IS the "go back and re-rate a specific season" flow,
  // no separate mechanism needed for it.
  //
  // The decision to offer per-season rating is made from realSeasons
  // (tmdbDetails-derived) directly, NOT from content.mediaType. That gate
  // existed in an earlier version and was the actual bug: some content
  // docs don't reliably carry an exact 'tv' string in mediaType (older
  // docs, docs created through a different path), so that check could
  // bail to the plain rating before ever looking at season data, even
  // for a show visibly showing "4 Seasons · 45 Eps" on the very same
  // screen, since that label is built from this exact same tmdbDetails.
  // Trusting the season data itself instead of a separate field that's
  // supposed to agree with it removes that whole failure mode. Only
  // falls back to a fresh getTMDbSeasons call, the race-condition case
  // this originally guarded against, when tmdbDetails genuinely hasn't
  // loaded anything yet.
  const [checkingSeasons, setCheckingSeasons] = useState(false);
  const [rateFlowSeasons, setRateFlowSeasons] = useState([]);
  const [rateFlowNewSeasonNumbers, setRateFlowNewSeasonNumbers] = useState([]);
  // Typical episode length, used to work out watch time per rated season.
  const [rateFlowAvgMinutes, setRateFlowAvgMinutes] = useState(42);
  const openRateFlow = async (isEditing) => {
    if (checkingSeasons) return; // guards against a double-tap firing a second fetch mid-check
    setEditingRating(isEditing);
    setRateFlowAvgMinutes(tmdbDetails?.avgEpisodeMinutes || 42);
    if (isEditing && myRating?.seasonRatings) {
      let seasonList = realSeasons;
      if (!seasonList.length) {
        const info = await getTMDbSeasonInfo(content.tmdbId);
        seasonList = info.seasons;
        setRateFlowAvgMinutes(info.avgEpisodeMinutes);
      }
      const ratedSet = new Set(ratedSeasonNumberList);
      setRateFlowSeasons(seasonList);
      setRateFlowNewSeasonNumbers(seasonList.map((x) => x.season_number).filter((n) => !ratedSet.has(n)));
      setSeasonModalVisible(true);
      return;
    }

    let seasonsFiltered = realSeasons;
    if (seasonsFiltered.length === 0 && content?.tmdbId && content?.mediaType !== 'movie') {
      setCheckingSeasons(true);
      try {
        const info = await getTMDbSeasonInfo(content.tmdbId);
        seasonsFiltered = info.seasons;
        setRateFlowAvgMinutes(info.avgEpisodeMinutes);
      } finally {
        setCheckingSeasons(false);
      }
    }

    if (seasonsFiltered.length > 1) {
      setRateFlowSeasons(seasonsFiltered);
      setRateChoiceVisible(true);
    } else {
      setModalVisible(true);
    }
  };

  const submitRating = async ({ stars, recommendPercent, seasonRatings, visibility, visibilityUserIds }) => {
    setModalVisible(false);
    const wasEditing = editingRating && myRating;
    setEditingRating(false);

    // Fired synchronously, right here, before any of the awaits below,
    // this is "the instant the rate button is tapped," not "whenever the
    // Firestore write eventually resolves." Only for genuinely new
    // ratings: edits don't earn additional activityXP (recordRatingAdded
    // below only awards it in the !wasEditing branch, see
    // services/badges.js), so showing the pill on an edit would promise
    // XP that was never actually granted.
    // A fully-private ("No one") rating is explicitly meant to not count
    // toward anything, XP included, same as watch hours/titles/badges
    // below.
    const isFullyPrivate = visibility === 'none';
    // Per-season ratings: which seasons existed, how long each is, and what
    // that makes the watch time and "finished or not" status of this save.
    const seasonMeta = seasonRatings && rateFlowSeasons.length ? buildSeasonMeta(rateFlowSeasons, rateFlowAvgMinutes) : null;
    const mergedSeason = seasonMeta
      ? mergeSeasonRating({
          oldRating: wasEditing ? myRating : null,
          seasonRatings,
          seasonRuntimes: seasonMeta.seasonRuntimes,
          knownSeasons: seasonMeta.knownSeasons,
        })
      : null;
    const ratedRuntimeMinutes = mergedSeason
      ? countedRuntimeMinutes(mergedSeason, content?.runtimeMinutes)
      : content?.runtimeMinutes;
    const partialNow = mergedSeason ? isPartialRating(mergedSeason) : false;
    if (!wasEditing && !isFullyPrivate) {
      const amount = computeRatingActivityXP({ mediaType: content?.mediaType, runtimeMinutes: ratedRuntimeMinutes });
      // key makes every rating's toast replay even if two in a row
      // happen to award the identical amount, see XPGainToast.
      setXpGain({ amount, key: Date.now() });
    }

    // Optimistic update: show the "Your rating" card and updated group
    // score immediately, using a temporary local rating, instead of the
    // old behavior where the modal closed and nothing visibly changed
    // until the write + a full reload round-tripped to Firestore.
    const previousRatings = ratings;
    const optimisticRating = {
      id: wasEditing ? myRating.id : `optimistic-${Date.now()}`,
      userId: user?.uid,
      userName: user?.displayName || 'Someone',
      stars,
      recommendPercent,
      review: wasEditing ? myRating.review : null,
      spoiler: wasEditing ? myRating.spoiler : false,
      visibility,
      visibilityUserIds,
      ...(mergedSeason ? {
        seasonRatings: mergedSeason.seasonRatings,
        knownSeasons: mergedSeason.knownSeasons,
        seasonRuntimes: mergedSeason.seasonRuntimes,
      } : {}),
    };
    setRatings((prev) => wasEditing
      ? prev.map((r) => (r.id === myRating.id ? { ...r, ...optimisticRating } : r))
      : [...prev, optimisticRating]);

    try {
      if (wasEditing) {
        // Review & spoiler (edited separately via ReviewCard) are untouched here.
        const oldStars = myRating.stars;
        const wasPrivate = myRating.visibility === 'none';
        const saved = await editRating(contentId, myRating.id, {
          stars, recommendPercent, visibility, visibilityUserIds,
          ...(seasonRatings ? {
            seasonRatings,
            ...(seasonMeta ? { seasonRuntimes: seasonMeta.seasonRuntimes, knownSeasons: seasonMeta.knownSeasons } : {}),
          } : {}),
        });
        const savedStars = saved?.stars ?? stars;

        // What this save changed about a per-season rating: which seasons
        // are new, whether an already rated one was changed, and whether the
        // show just became fully rated.
        const seasonMode = !!saved?.seasonRatings;
        const convertedFromWhole = seasonMode && !myRating.seasonRatings;
        const oldRatedSet = new Set(ratedSeasonNumbers(myRating));
        const addedNumbers = seasonMode ? ratedSeasonNumbers(saved).filter((n) => !oldRatedSet.has(n)) : [];
        const editedExisting = seasonMode
          && [...oldRatedSet].some((n) => saved.seasonRatings[String(n)] !== myRating.seasonRatings?.[String(n)]);
        const wasPartial = isPartialRating(myRating);
        const isPartialAfter = seasonMode ? isPartialRating(saved) : false;
        const addedMinutes = addedNumbers.reduce((sum, n) => sum + (saved?.seasonRuntimes?.[String(n)] || 0), 0);

        if (user?.uid) {
          if (wasPrivate !== isFullyPrivate || convertedFromWhole) {
            // Crossed the private/public line, ratingsCount, watch
            // hours, genre/decade counts etc. all need to appear or
            // disappear together, not just the stars delta, so a full
            // honest recompute (which already excludes 'none'-visibility
            // ratings) is simpler and safer than hand-rolling every
            // field's +1/-1 here. The same goes for a whole-show rating
            // switched to per-season, where the counted watch time can
            // go down as well as up.
            recomputeAndPersistBadgeStats(user.uid)
              .then((stats) => stats && evaluateBadgeProgress(user.uid, stats))
              .catch(() => {});
          } else if (!isFullyPrivate) {
            const progress = seasonMode
              ? recordSeasonRatingProgress(user.uid, { contentId,
                  oldStars,
                  newStars: savedStars,
                  oldCountedMinutes: countedRuntimeMinutes(myRating, content?.runtimeMinutes),
                  addedMinutes,
                  mediaType: 'tv',
                  wasPartial,
                  isPartialNow: isPartialAfter,
                  editedExisting,
                })
              : recordRatingEdited(user.uid, { oldStars, newStars: stars });
            progress
              .then((stats) => stats && evaluateBadgeProgress(user.uid, stats))
              .catch(() => {});
          }
          // Stayed private the whole time: nothing counted before, nothing counts now.
        }

        // Friends hear about newly rated seasons (never about a changed
        // score), e.g. "Saif rated S3, S4 of Peaky Blinders 7.8★".
        if (!isFullyPrivate && !convertedFromWhole && addedNumbers.length > 0) {
          logActivity({
            type: 'rated', userId: user?.uid, userName: user?.displayName || 'Someone',
            contentId, contentName: content?.name,
            extra: { stars: savedStars, seasonLabel: formatSeasonLabel(addedNumbers) },
            visibility, visibilityUserIds,
          }).catch(() => {});
        }

        // A prediction waits until the show is fully rated, then resolves
        // against the final average.
        if (user?.uid && !isFullyPrivate && wasPartial && !isPartialAfter) {
          checkAndResolvePrediction(user.uid, contentId, savedStars)
            .then((outcome) => {
              if (!outcome) return;
              setPredictionOutcome(outcome);
              attachRatingBadgeMeta(contentId, myRating.id, {
                predictedStars: outcome.predicted ?? null,
                predictionCorrect: outcome.isCorrect ?? null,
              }).catch(() => {});
            })
            .catch(() => {});
        }
        if (!isFullyPrivate && !isPartialAfter) {
          evaluateDuelCandidates(contentId).catch(() => {});
        }
      } else {
        const wasFirstRatingOnContent = (content?.ratingCount || 0) === 0;
        const wasInWatchlistAtSubmit = inWatchlist;
        // Community-average comparison for Hot Take/Contrarian, computed
        // from the content doc's own denormalized ratingSum/ratingCount,
        // this is every OTHER rater's average, since this user hasn't
        // rated yet at this point (wasFirstRatingOnContent aside, "self"
        // was never in that sum before this write). No extra read.
        const communityRatingsCount = content?.ratingCount || 0;
        const communityAvgExcludingSelf = communityRatingsCount > 0 ? (content.ratingSum || 0) / communityRatingsCount : null;

        // checkAndResolvePrediction and recordRatingAdded don't depend on
        // each other's result, running them in parallel instead of one
        // after the other roughly halves the wait before the badge-unlock
        // toast can even start evaluating (that's fired from the stats
        // this returns, further down). This was the main reason toasts
        // felt slow to appear: several independent network round trips
        // were chained sequentially instead of run together.
        let badgeMeta = null;
        let predictionOutcome = null;
        // A fully-private rating skips prediction resolution, badge
        // stats, and the activity feed entirely, it must not count
        // toward anything, and posting to the activity feed would leak
        // that this title was even rated to friends, defeating the
        // point of "No one" visibility.
        if (user?.uid && !isFullyPrivate) {
          const [predictionResult, stats] = await Promise.all([
            // A prediction on a show rated only in part waits until the show
            // is fully rated (see the edit path above), so the guess is not
            // judged against a provisional average.
            partialNow ? Promise.resolve(null) : checkAndResolvePrediction(user.uid, contentId, stars).catch(() => null),
            recordRatingAdded(user.uid, {
              contentId,
              stars, contentGenres: content?.genres, contentYear: content?.year, wasFirstRatingOnContent, wasInWatchlist: wasInWatchlistAtSubmit,
              director: content?.director, collectionId: content?.collectionId,
              popularity: content?.popularity, voteCount: content?.voteCount, releaseDate: content?.releaseDate,
              communityAvgExcludingSelf, communityRatingsCount,
              // Only the rated seasons' watch time when the show is rated in part.
              runtimeMinutes: ratedRuntimeMinutes, mediaType: content?.mediaType, isPartial: partialNow,
            }).catch(() => null),
          ]);
          predictionOutcome = predictionResult;
          if (stats) {
            badgeMeta = stats._badgeMeta || null;
            evaluateBadgeProgress(user.uid, stats).catch(() => {});
          }
          if (predictionOutcome) setPredictionOutcome(predictionOutcome);
        }

        // Same reasoning, logActivity doesn't need addRating's result (it
        // doesn't touch ratingRef), so there's no need to wait for one
        // before starting the other.
        await Promise.all([
          addRating({
            contentId, userId: user?.uid, userName: user?.displayName || 'Someone', stars, recommendPercent,
            badgeMeta,
            predictedStars: predictionOutcome?.predicted ?? null,
            predictionCorrect: predictionOutcome?.isCorrect ?? null,
            seasonRatings,
            ...(mergedSeason ? { knownSeasons: mergedSeason.knownSeasons, seasonRuntimes: mergedSeason.seasonRuntimes } : {}),
            visibility, visibilityUserIds,
          }),
          ...(isFullyPrivate ? [] : [logActivity({
            type: 'rated', userId: user?.uid, userName: user?.displayName || 'Someone',
            contentId, contentName: content?.name,
            // A show rated in part says which seasons, e.g. "rated S1, S2 of ...".
            extra: { stars, ...(partialNow ? { seasonLabel: formatSeasonLabel(ratedSeasonNumbers({ seasonRatings })) } : {}) },
            visibility, visibilityUserIds,
          })]),
        ]);

        if (!isFullyPrivate && !partialNow) {
          evaluateDuelCandidates(contentId).catch(() => {});
        }

        // Series Completionist, only worth the extra read+TMDb lookup
        // when this title is actually part of a collection. Skipped for
        // a private rating, same "doesn't count toward badges" rule.
        if (user?.uid && content?.collectionId && !isFullyPrivate) {
          checkAndRecordFranchiseCompletion(user.uid, content.collectionId, getCollectionMovieIds).catch(() => {});
        }

        // Rated it, it's not "to watch" anymore, so take it off the
        // watchlist automatically instead of leaving it there stale.
        // Reuses the exact same removal path as the manual toggle button
        // (removeFromWatchlist + the watchlistSize badge stat). The toast
        // and UI update now fire immediately instead of waiting on the
        // write to land, this was the biggest source of the toast feeling
        // slow to appear, since it used to be the fifth network round trip
        // in a row before anything showed on screen. load() below still
        // reconciles with the server afterward, so a rare failed write
        // here gets corrected rather than silently drifting.
        if (wasInWatchlistAtSubmit && user?.uid) {
          setInWatchlist(false);
          setToast({ icon: 'BookmarkMinus', title: `${content?.name || 'Title'} removed from watchlist` });
          removeFromWatchlist(user.uid, contentId)
            .then(() => recordWatchlistSizeChanged(user.uid, -1).catch(() => {}))
            .catch(() => {
              // Rating already saved, losing the watchlist cleanup silently
              // is fine, load() below will reconcile actual server state.
            });
        }
      }
      // Reconcile with the server's version (real IDs, any server-computed
      // fields) now that the write has actually landed.
      await reload();
    } catch (err) {
      const netState = await NetInfo.fetch();
      const offline = netState.isConnected === false || netState.isInternetReachable === false;
      if (offline) {
        // Transactions (addRating/editRating) can't queue themselves the
        // way a plain write can, so queue it ourselves and leave the
        // optimistic rating showing, it'll sync next time we're online
        // instead of getting rolled back with a scary error.
        await enqueuePendingWrite({
          type: wasEditing ? 'editRating' : 'addRating',
          payload: wasEditing
            ? { contentId, ratingId: myRating.id, updates: { stars, recommendPercent, ...(seasonRatings ? { seasonRatings, ...(seasonMeta || {}) } : {}) } }
            : { contentId, userId: user?.uid, userName: user?.displayName || 'Someone', stars, recommendPercent, ...(seasonRatings ? { seasonRatings, ...(seasonMeta || {}) } : {}) },
        });
      } else {
        setRatings(previousRatings);
        Alert.alert('Failed to save rating', err.message);
      }
    }
  };

  // Drives the spinner over the "Your rating" card's action row while the
  // delete is in flight, and the card's own exit animation once it
  // actually leaves, see the AnimatePresence wrapping myRatingCard below.
  const [removingRating, setRemovingRating] = useState(false);

  const handleRemoveRating = () => {
    if (!myRating) return;
    Haptics.selectionAsync();
    Alert.alert(
      'Remove your rating?',
      `This deletes your rating and review for ${content?.name}. This can't be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            setRemovingRating(true);
            try {
              const removedRating = myRating;
              await deleteRating(contentId, myRating.id);
              // Update what's on screen immediately instead of waiting on
              // a full reload, deleteRating is the one write that has to
              // land before anything else; the rest (community average
              // reconciling, badge stats) can catch up in the background.
              setRatings((prev) => prev.filter((r) => r.id !== removedRating.id));
              setPredictionOutcome(null);
              if (user?.uid) {
                recordRatingRemoved(user.uid, { badgeMeta: removedRating.badgeMeta, contentId, rating: removedRating, content })
                  .then((stats) => stats && evaluateBadgeProgress(user.uid, stats))
                  .catch(() => {});
              }
              reload();
            } catch (err) {
              Alert.alert("Couldn't remove rating", err.message);
            } finally {
              setRemovingRating(false);
            }
          },
        },
      ]
    );
  };

  const toggleWatchlist = () => {
    if (!user || watchlistLoading || watchlistMutationRef.current) return;
    watchlistMutationRef.current = true;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Animated.sequence([
      Animated.spring(bookmarkScale, { toValue: 1.35, useNativeDriver: true, speed: 60, bounciness: 12 }),
      Animated.spring(bookmarkScale, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 8 }),
    ]).start();
    // Flip immediately and fire the write in the background, this used to
    // await the Firestore round trip before updating the icon, which was
    // exactly why toggling watchlist felt slow. Rolls back only if the
    // write genuinely fails; watchlistLoading here is just a rapid-tap
    // guard, not something the UI blocks on visually.
    setWatchlistLoading(true);
    const wasIn = inWatchlist;
    setInWatchlist(!wasIn);
    const action = wasIn
      ? removeFromWatchlist(user.uid, contentId).then(() => recordWatchlistSizeChanged(user.uid, -1).catch(() => {}))
      : addToWatchlist(user.uid, { contentId, contentName: content?.name, thumbnailUrl: content?.thumbnailUrl }).then(() => recordWatchlistSizeChanged(user.uid, 1).catch(() => {}));
    action
      .catch(() => setInWatchlist(wasIn))
      .finally(() => {
        watchlistMutationRef.current = false;
        setWatchlistLoading(false);
      });
  };

  const handleHeroDoubleTap = (event) => {
    const now = Date.now();
    if (now - heroLastTapRef.current < 300) {
      heroLastTapRef.current = 0;
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      const burstSize = 88;
      const windowWidth = Dimensions.get('window').width;
      const localX = event?.nativeEvent?.locationX ?? windowWidth / 2;
      const localY = event?.nativeEvent?.locationY ?? HERO_HEIGHT / 2;
      const x = Math.max(burstSize / 2, Math.min(localX, windowWidth - burstSize / 2));
      const y = Math.max(burstSize / 2, Math.min(localY, HERO_HEIGHT - burstSize / 2));
      const run = ++heroBurstRunRef.current;
      setHeroBurstPosition({ left: x - burstSize / 2, top: y - burstSize / 2 });
      heroBurstScale.stopAnimation();
      heroBurstOpacity.stopAnimation();
      heroBurstScale.setValue(0.45);
      heroBurstOpacity.setValue(0);
      requestAnimationFrame(() => {
        if (run !== heroBurstRunRef.current) return;
        Animated.sequence([
          Animated.parallel([
            Animated.spring(heroBurstScale, {
              toValue: 1.14,
              damping: 9,
              stiffness: 230,
              mass: 0.65,
              useNativeDriver: true,
            }),
            Animated.timing(heroBurstOpacity, { toValue: 1, duration: 90, useNativeDriver: true }),
          ]),
          Animated.delay(240),
          Animated.parallel([
            Animated.timing(heroBurstScale, { toValue: 1.65, duration: 220, useNativeDriver: true }),
            Animated.timing(heroBurstOpacity, { toValue: 0, duration: 220, useNativeDriver: true }),
          ]),
        ]).start(({ finished }) => {
          if (finished && run === heroBurstRunRef.current) setHeroBurstPosition(null);
        });
      });
      // Animate immediately; the watchlist write is optimistic and never
      // blocks or delays this independent native-driver pop.
      if (!inWatchlist && !watchlistMutationRef.current) toggleWatchlist();
    } else {
      heroLastTapRef.current = now;
    }
  };

  // Rewatch tracking, bumps a count on the user's own rating doc via
  // recordRewatch(contentId, ratingId) in db.js. Optimistic (updates
  // instantly, rolls back on failure) same as the other actions here.
  // Long-pressing the same button removes one via undoRewatch, there was
  // previously no way back from a stray tap.
  const handleRewatch = () => {
    if (!myRating || rewatchBusy) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const current = localRewatchCount ?? myRating.rewatchCount ?? 0;
    setLocalRewatchCount(current + 1);
    setRewatchBusy(true);
    recordRewatch(contentId, myRating.id)
      .catch(() => setLocalRewatchCount(current))
      .finally(() => setRewatchBusy(false));
  };
  const handleUndoRewatch = () => {
    const current = localRewatchCount ?? myRating?.rewatchCount ?? 0;
    if (!myRating || rewatchBusy || current <= 0) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setLocalRewatchCount(current - 1);
    setRewatchBusy(true);
    undoRewatch(contentId, myRating.id)
      .catch(() => setLocalRewatchCount(current))
      .finally(() => setRewatchBusy(false));
  };

  const openTrailer = useCallback(() => {
    if (!tmdbDetails?.trailerKey) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    // Was Linking.openURL(...) out to the YouTube app/browser, now plays
    // in-app via TrailerPlayerModal instead, so this button and the new
    // trailer tile at the front of the Photos carousel behave the same
    // way instead of one bouncing out and the other staying in-app.
    setTrailerVisible(true);
  }, [tmdbDetails?.trailerKey]);

  const openActor = useCallback((person, department = 'Acting') => {
    Haptics.selectionAsync();
    navigation.navigate('Actor', { personId: person.id, personName: person.name, profileUrl: person.profileUrl, department });
  }, [navigation]);

  // Tapping a recommended title: if it's already in the library, jump to it;
  // otherwise add it fresh (same pattern as the TMDb search screen).
  // Tapping a genre or TMDb keyword tag: push the category browser onto
  // *this* stack (Home/Explore/Chats all register 'ExploreCategory' now)
  // so the header back button returns here, instead of jumping tabs to
  // Explore's own stack where there'd be nothing to go back to.
  const openGenreTag = (genreName) => {
    Haptics.selectionAsync();
    const genreId = genreIdForName(genreName);
    navigation.push('ExploreCategory', {
      filterLabel: genreName,
      customFilters: { genres: genreId ? [genreId] : [] },
    });
  };

  const openKeywordTag = (keyword) => {
    Haptics.selectionAsync();
    navigation.push('ExploreCategory', {
      filterLabel: keyword.name,
      customFilters: { keywordId: keyword.id },
    });
  };

  const handleSelectRecommendation = useCallback(async (item, open) => {
    setAddingRecId(item.tmdbId);
    // Resolves to the function that performs the push (or null on failure).
    // With `open` (card-morph), it runs in parallel with the animation.
    const work = async () => {
      try {
        const ref = await ensureContentDoc({
          tmdbId: item.tmdbId,
          mediaType: item.mediaType || null,
          name: item.name,
          thumbnailUrl: item.posterUrl,
          year: item.year ? Number(item.year) : null,
          genres: item.genres || [],
          addedBy: user?.uid,
          overview: item.overview || null,
          tmdbRating: item.tmdbRating ?? null,
        });
        if (ref._created) {
          await logActivity({
            type: 'added_content',
            userId: user?.uid,
            userName: user?.displayName || 'Someone',
            contentId: ref.id,
            contentName: item.name,
          });
        }
        return () => navigation.push('ContentDetail', { contentId: ref.id, morph: !!open });
      } catch (err) {
        Alert.alert('Failed to add', err.message);
        return null;
      } finally {
        setAddingRecId(null);
      }
    };
    if (open) open(work);
    else { const go = await work(); if (go) go(); }
  }, [user, navigation]);

  // These horizontal rails used to mount every remote image at once inside
  // the page ScrollView. VirtualizedList keeps only the nearby cards mounted,
  // which reduces both view count and decoded-image memory on smaller phones.
  const galleryItems = useMemo(() => {
    const photos = (tmdbDetails?.images || []).map((uri, index) => ({
      key: `photo-${index}`,
      type: 'photo',
      uri,
      index,
    }));
    return tmdbDetails?.trailerKey
      ? [{ key: 'trailer', type: 'trailer', trailerKey: tmdbDetails.trailerKey }, ...photos]
      : photos;
  }, [tmdbDetails?.images, tmdbDetails?.trailerKey]);

  const renderCastItem = useCallback(({ item, index }) => (
    <Animated.View style={staggerStyle(index)}>
      <CastCard
        person={item}
        onPress={openActor}
        onLongPress={openCastPreview}
        isFollowing={followedPersonIds.has(String(item.id))}
        followBusy={followBusyPersonId === String(item.id)}
        onToggleFollow={toggleFollowPerson}
      />
    </Animated.View>
  ), [followedPersonIds, followBusyPersonId, openActor, openCastPreview, staggerStyle, toggleFollowPerson]);

  const renderGalleryItem = useCallback(({ item }) => {
    if (item.type === 'trailer') {
      return (
        <TouchableOpacity activeOpacity={0.85} onPress={openTrailer}>
          <Image
            source={{ uri: `https://img.youtube.com/vi/${item.trailerKey}/hqdefault.jpg` }}
            style={[styles.galleryImage, { backgroundColor: colors.surface }]}
            contentFit="cover"
            transition={120}
            cachePolicy="disk"
            priority="low"
          />
          <View style={styles.trailerTileOverlay} pointerEvents="none">
            <View style={styles.trailerTilePlay}>
              <Play size={20} color="#fff" fill="#fff" />
            </View>
            <Text style={styles.trailerTileLabel}>Trailer</Text>
          </View>
        </TouchableOpacity>
      );
    }
    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => { Haptics.selectionAsync(); setLightboxIndex(item.index); }}
      >
        <Image
          source={{ uri: item.uri }}
          style={[styles.galleryImage, { backgroundColor: colors.surface }]}
          contentFit="cover"
          transition={120}
          cachePolicy="disk"
          priority="low"
        />
      </TouchableOpacity>
    );
  }, [colors.surface, openTrailer]);

  const renderRecommendationItem = useCallback(({ item, index }) => (
    <Animated.View style={staggerStyle(index)}>
      <RecommendationCard
        item={item}
        loading={addingRecId === item.tmdbId}
        onPress={handleSelectRecommendation}
        onLongPress={openRecPreview}
      />
    </Animated.View>
  ), [addingRecId, handleSelectRecommendation, openRecPreview, staggerStyle]);

  // Only the fast Firestore fetch (content + ratings) gates the initial
  // render now, the slower TMDb enrichment call used to hold up the
  // *entire* page behind one full-screen skeleton, even though most of
  // what it fetches (cast, gallery, tagline) is secondary, and the group
  // rating box below doesn't even depend on it. Each section that
  // genuinely needs tmdbDetails now shows its own small SkeletonBlock and
  // reveals independently once tmdbReady flips, instead of everyone
  // waiting on the slowest section.
  if (!content) {
    // A failed initial fetch used to leave the user staring at the skeleton
    // forever with no way out. Only shown pre-first-load (loadError is
    // never set by a background `reload()` failure, see loadCore/reload
    // above) so this never yanks away content that's already rendered.
    if (loadError) {
      return (
        <Animated.View style={[styles.container, styles.errorContainer, { backgroundColor: colors.bg, opacity: errorOpacity }]}>
          <Film size={40} color={colors.textSecondary} />
          <Text style={[typography.body, { textAlign: 'center', marginTop: spacing.md, marginBottom: spacing.lg }]}>
            Couldn't load this title. Check your connection and try again.
          </Text>
          <PressScale
            onPress={() => { loadCore().then(enrichWithTmdb).catch(() => {}); }}
            style={[styles.retryButton, { backgroundColor: colors.primary }]}
          >
            <Text style={styles.retryButtonText}>Retry</Text>
          </PressScale>
        </Animated.View>
      );
    }
    return <ContentDetailSkeleton />;
  }

  // Only ever the real backdrop, content.thumbnailUrl (a poster, narrow
  // aspect ratio) used to fill in here while waiting on tmdbDetails, which
  // is exactly the "image changes after loading" bug: a portrait poster
  // stretched into this wide hero slot, then swapped for the real backdrop
  // a moment later. That swap used to be invisible because the whole page
  // used to wait for tmdbReady before rendering anything, so backdropUrl
  // was already there by the time the hero ever painted. Now that content
  // shows immediately, that fallback became visible, so it's gone, and
  // "still loading" is shown as an actual loading state below instead of
  // substituting a different image.
  const heroImageUri = tmdbDetails?.backdropUrl;
  // Hero parallax: scrolling down slides the image up slower than the
  // content over it (the classic parallax feel); pulling down past the top
  // (iOS overscroll) zooms it in instead of showing empty space above it.
  const heroParallaxTranslate = scrollY.interpolate({
    inputRange: [-HERO_HEIGHT, 0, HERO_HEIGHT],
    outputRange: [HERO_HEIGHT * 0.5, 0, -HERO_HEIGHT * 0.35],
    extrapolate: 'clamp',
  });
  const heroParallaxScale = scrollY.interpolate({
    inputRange: [-HERO_HEIGHT, 0],
    outputRange: [2, 1],
    extrapolateRight: 'clamp',
  });
  const overview = content.overview;

  return (
    <View ref={morphShotRef} collapsable={false} style={{ flex: 1 }}>
    <KeyboardScreen style={[styles.container, { backgroundColor: colors.bg }]}>
    <Animated.ScrollView
      style={[styles.container, { backgroundColor: colors.bg }]}
      contentContainerStyle={{ paddingBottom: 60 }}
      keyboardShouldPersistTaps="handled"
      removeClippedSubviews
      onScroll={Animated.event(
        [{ nativeEvent: { contentOffset: { y: scrollY } } }],
        { useNativeDriver: true }
      )}
      scrollEventThrottle={16}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onPullToRefresh}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }
    >

      {/* ── Hero ── */}
      <Animated.View style={{ opacity: heroOpacity, transform: [{ scale: heroScale }] }}>
        <View style={styles.heroWrap}>
          <Pressable onPress={handleHeroDoubleTap}>
            <Animated.View style={{ transform: [{ translateY: heroParallaxTranslate }, { scale: heroParallaxScale }] }}>
              {heroImageUri ? (
                <Image
                  source={{ uri: heroImageUri }}
                  style={styles.heroImage}
                  contentFit="cover"
                  transition={300}
                  cachePolicy="memory-disk"
                  priority="high"
                  onLoad={() => { if (route.params?.morph) notifyDetailReady(route.key); }}
                  onError={() => { if (route.params?.morph) notifyDetailReady(route.key); }}
                />
              ) : !tmdbReady ? (
                <SkeletonBlock style={styles.heroImage} />
              ) : (
                <View style={[styles.heroImage, styles.heroPlaceholder, { backgroundColor: colors.surface }]}>
                  <Film size={64} color={colors.textSecondary} />
                </View>
              )}
            </Animated.View>
          </Pressable>
          {heroBurstPosition && (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.heroBurst,
                heroBurstPosition,
                {
                  opacity: heroBurstOpacity,
                  transform: [{ scale: heroBurstScale }],
                },
              ]}
            >
              <Bookmark size={68} color="#fff" fill={colors.primary} />
            </Animated.View>
          )}
          <LinearGradient
            colors={['rgba(8,15,26,0.1)', 'rgba(8,15,26,0.55)', colors.bg]}
            locations={[0, 0.55, 1]}
            style={StyleSheet.absoluteFillObject}
            pointerEvents="none"
          />
          {/* Watchlist button */}
          <TouchableOpacity
            onPress={toggleWatchlist}
            style={styles.heroBookmark}
            accessibilityRole="button"
            accessibilityLabel={inWatchlist ? 'Remove from watchlist' : 'Add to watchlist'}
          >
            <Animated.View style={{ transform: [{ scale: bookmarkScale }] }}>
              <Bookmark
                size={24}
                color={inWatchlist ? colors.primary : '#fff'}
                fill={inWatchlist ? colors.primary : 'transparent'}
              />
            </Animated.View>
          </TouchableOpacity>
          {/* Recommend to a friend */}
          <TouchableOpacity
            onPress={() => { Haptics.selectionAsync(); setRecommendVisible(true); }}
            style={[styles.heroBookmark, { right: 56 }]}
            accessibilityRole="button"
            accessibilityLabel="Recommend to a friend"
          >
            <Send size={22} color="#fff" />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => { Haptics.selectionAsync(); setAttachToChatVisible(true); }}
            style={[styles.heroBookmark, { right: 144 }]}
            accessibilityRole="button"
            accessibilityLabel="Attach this title to a chat"
          >
            <MessageCircle size={22} color="#fff" />
          </TouchableOpacity>
          {/* Quick add to one of my lists */}
          <TouchableOpacity
            onPress={() => { Haptics.selectionAsync(); setAddToListVisible(true); }}
            style={[styles.heroBookmark, { right: 100 }]}
            accessibilityRole="button"
            accessibilityLabel="Add to a list"
          >
            <ListPlus size={22} color="#fff" />
          </TouchableOpacity>
          {/* TMDb score badge overlay */}
          {(tmdbDetails?.tmdbRating || content.tmdbRating) && (
            <View style={[styles.tmdbBadge, { borderColor: `${colors.secondary}66` }]}>
              <Star size={11} color={colors.secondary} fill={colors.secondary} />
              <Text style={[styles.tmdbBadgeText, { color: colors.secondary }]}>{tmdbDetails?.tmdbRating ?? content.tmdbRating}</Text>
              <Text style={[styles.tmdbBadgeText, { fontSize: 10, color: `${colors.secondary}aa` }]}>TMDb</Text>
            </View>
          )}
          {/* Title overlay */}
          <View style={styles.heroBottom}>
            <Text style={styles.heroTitle} numberOfLines={2}>{content.name}</Text>
            <View style={styles.heroMetaRow}>
              {!!content.year && <Text style={styles.heroMeta}>{content.year}</Text>}
              {content.genres?.slice(0, 3).map((g) => (
                <TouchableOpacity key={g} onPress={() => openGenreTag(g)} style={styles.heroGenreChip} activeOpacity={0.7}>
                  <Text style={styles.heroGenreChipText}>{g}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </View>
      </Animated.View>

      {/* ── Body ── */}
      <Animated.View style={[{ opacity: bodyOpacity, transform: [{ translateY: bodySlide }] }, { paddingHorizontal: spacing.lg }]}>

        {/* Info pills, previously only rendered once tmdbDetails arrived,
            with nothing reserving their height in the meantime, so this
            whole row (plus the tagline below) would pop in above the score
            cards a moment later and visibly shove them down. Now a
            skeleton placeholder holds the same approximate space from the
            start, so the score cards' position doesn't move once real
            data lands. */}
        {/* Crossfade instead of a hard swap, same skeleton/real branches as
            before, just wrapped so the handoff fades rather than pops.
            exitBeforeEnter: without it, the exiting skeleton and the
            entering real content are both mounted during the 220ms
            crossfade, so the row briefly holds BOTH their heights at once and
           everything below gets shoved down, then snaps back up a
            moment later. That's the flash. exitBeforeEnter waits for the
            skeleton to finish fading out before the real content mounts,
            so there's never a moment with both in the layout. */}
        <AnimatePresence exitBeforeEnter>
          <MotiView
            key={tmdbReady ? 'pills-real' : 'pills-skeleton'}
            from={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ type: 'timing', duration: TOP_AREA_CROSSFADE_MS }}
          >
        {!tmdbReady ? (
          <View style={styles.pillsRow}>
            <SkeletonBlock style={{ width: 64, height: 28, borderRadius: radius.pill }} />
            <SkeletonBlock style={{ width: 88, height: 28, borderRadius: radius.pill }} />
          </View>
        ) : (
          <View style={styles.pillsRow}>
            {tmdbDetails?.contentRating && <InfoPill icon={ShieldCheck} label={tmdbDetails.contentRating} />}
            {tmdbDetails?.runtimeLabel && <InfoPill icon={Clock} label={tmdbDetails.runtimeLabel} />}
            {tmdbDetails?.status && tmdbDetails.status !== 'Released' && <InfoPill icon={Radio} label={tmdbDetails.status} />}
            {tmdbDetails?.originalLanguage && tmdbDetails.originalLanguage !== 'EN' && (
              <InfoPill icon={Languages} label={tmdbDetails.originalLanguage} />
            )}
          </View>
        )}
          </MotiView>
        </AnimatePresence>

        {/* Tagline, same reasoning as the pills above (see the
            exitBeforeEnter note there, same fix, same reason). */}
        <AnimatePresence exitBeforeEnter>
          <MotiView
            key={tmdbReady ? 'tagline-real' : 'tagline-skeleton'}
            from={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ type: 'timing', duration: TOP_AREA_CROSSFADE_MS }}
          >
        {!tmdbReady ? (
          <SkeletonBlock style={{ width: '65%', height: 18, marginBottom: spacing.md }} />
        ) : tmdbDetails?.tagline ? (
          <Text style={[styles.tagline, { color: colors.textSecondary }]}>"{tmdbDetails.tagline}"</Text>
        ) : null}
          </MotiView>
        </AnimatePresence>

        {/* Scores row: TMDb vs Group, each box resolves independently.
            Group comes from `ratings`, which loads together with `content`,
            so it's ready immediately. TMDb rating may already be cached on
            `content` from a previous view (see updateContentTmdbRating in
            load()), if so it shows immediately too; if not, it shows its
            own skeleton until the TMDb call finishes, rather than the old
            behavior where both boxes were stuck behind one shared loading
            state that didn't match either box's actual readiness. */}
        {(() => {
          const tmdbRating = tmdbDetails?.tmdbRating ?? content.tmdbRating;
          const tmdbStillLoading = !tmdbReady && tmdbRating == null && content.tmdbId;
          if (!tmdbStillLoading && tmdbRating == null && avgStars == null) return null;
          return (
            <AnimatePresence exitBeforeEnter>
              <MotiView
                key={tmdbStillLoading ? 'score-skeleton' : 'score-real'}
                from={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ type: 'timing', duration: TOP_AREA_CROSSFADE_MS }}
              >
            <View style={styles.scoresRow}>
              {tmdbStillLoading ? (
                <View style={[styles.scoreCard, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
                  <SkeletonBlock style={{ width: 44, height: 14, marginBottom: 2 }} />
                  <SkeletonBlock style={{ width: 40, height: 32 }} />
                  <SkeletonBlock style={{ width: 56, height: 18 }} />
                </View>
              ) : tmdbRating != null && (
                <View style={[styles.scoreCard, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
                  <View style={styles.scoreLabel}>
                    <Star size={13} color={colors.secondary} fill={colors.secondary} />
                    <Text style={[styles.scoreLabelText, { color: colors.secondary }]}>TMDb</Text>
                  </View>
                  <Text style={[styles.scoreNumber, { color: colors.text }]}>{tmdbRating}</Text>
                  {tmdbDetails?.tmdbVotes ? (
                    <Text style={typography.caption}>{tmdbDetails.tmdbVotes >= 1000
                      ? `${(tmdbDetails.tmdbVotes / 1000).toFixed(0)}K votes`
                      : `${tmdbDetails.tmdbVotes} votes`}</Text>
                  ) : null}
                </View>
              )}
              {avgStars != null && (
                <View style={[styles.scoreCard, { backgroundColor: colors.surface, borderColor: `${colors.primary}55` }]}>
                  <View style={styles.scoreLabel}>
                    <Users size={13} color={colors.primary} />
                    <Text style={[styles.scoreLabelText, { color: colors.primary }]}>Group</Text>
                  </View>
                  <Text style={[styles.scoreNumber, { color: colors.primary }]}>{avgStars}</Text>
                  <Text style={typography.caption}>{ratings.length} rating{ratings.length !== 1 ? 's' : ''}</Text>
                </View>
              )}
            </View>
              </MotiView>
            </AnimatePresence>
          );
        })()}

        {/* Friends who watched, quick social proof, tapping it jumps
            straight to the friends-only reviews filter below. */}
        {friendsWhoRated.length > 0 && (
          <TouchableOpacity
            onPress={() => { Haptics.selectionAsync(); setReviewFilter('friends'); }}
            activeOpacity={0.7}
            style={styles.friendsWatchedRow}
          >
            <View style={{ flexDirection: 'row' }}>
              {friendsWhoRated.slice(0, 5).map((f, i) => (
                f.photoURL ? (
                  <Image
                    key={f.userId}
                    source={{ uri: f.photoURL }}
                    style={[styles.friendsWatchedAvatar, { marginLeft: i === 0 ? 0 : -10, borderColor: colors.bg }]}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                  />
                ) : (
                  <View
                    key={f.userId}
                    style={[styles.friendsWatchedAvatar, styles.friendsWatchedAvatarFallback, { marginLeft: i === 0 ? 0 : -10, borderColor: colors.bg, backgroundColor: colors.surface }]}
                  >
                    <User size={12} color={colors.textSecondary} />
                  </View>
                )
              ))}
            </View>
            <Text style={[typography.caption, { marginLeft: SPACING.sm, flex: 1 }]} numberOfLines={1}>
              {friendsWhoRated.length === 1
                ? `${friendsWhoRated[0].name || 'A friend'} watched this`
                : `${friendsWhoRated.length} friends watched this`}
            </Text>
            <ChevronRight size={16} color={colors.textSecondary} />
          </TouchableOpacity>
        )}

        {/* Rate / My rating, the app's core action lives right under the scores,
            not buried after five other sections. */}
        <View style={[styles.section, { marginTop: 0 }]}>
          <AnimatePresence>
          {myRating ? (
            <MotiView
              key="myRatingCard"
              from={{ opacity: 0, scale: 0.92, translateY: 10 }}
              animate={{ opacity: 1, scale: 1, translateY: 0 }}
              exit={{ opacity: 0, scale: 0.94, height: 0, marginTop: 0, marginBottom: 0 }}
              transition={{ type: 'timing', duration: 260 }}
              style={{ overflow: 'hidden' }}
            >
            <View style={[
              styles.myRatingCard,
              {
                backgroundColor: colors.bg, borderWidth: 0,
                shadowColor: '#000', shadowOpacity: 0.16, shadowRadius: 14,
                shadowOffset: { width: 0, height: 6 }, elevation: 5,
              },
            ]}>
              <View>
                <Text style={typography.caption}>
                  Your rating{formatRatingTimeAgo(myRating.createdAt) ? ` · ${formatRatingTimeAgo(myRating.createdAt)}` : ''}
                </Text>
                <RatingBadge rating={myRating.stars} showDenom />
              </View>
              {/* Wraps instead of a fixed row now, with Rewatch added this
                  row got wide enough to spill past the card's edge on
                  narrower phones. While a removal is in flight the whole
                  row is replaced with a spinner, no button taps mid-delete. */}
              {removingRating ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: SPACING.sm, marginTop: spacing.sm }}>
                  <ActivityIndicator color={colors.lost} />
                  <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, marginLeft: SPACING.sm }}>Removing…</Text>
                </View>
              ) : (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, marginTop: spacing.sm }}>
                  <PressableScale
                    onPress={handleRewatch}
                    onLongPress={handleUndoRewatch}
                    disabled={rewatchBusy}
                    style={[styles.changeRatingBtn, { backgroundColor: `${colors.tertiary}22`, paddingHorizontal: 10 }]}
                    accessibilityRole="button"
                    accessibilityLabel="Mark as rewatched. Long-press to undo."
                  >
                    <Repeat size={14} color={colors.tertiary} />
                    {!!(localRewatchCount ?? myRating.rewatchCount) && (
                      <Text style={{ color: colors.tertiary, ...TYPOGRAPHY.caption, marginLeft: 4 }}>
                        ×{localRewatchCount ?? myRating.rewatchCount}
                      </Text>
                    )}
                  </PressableScale>
                  <PressableScale
                    onPress={() => { Haptics.selectionAsync(); setShareCardVisible(true); }}
                    style={[styles.changeRatingBtn, { backgroundColor: `${colors.primary}22` }]}
                  >
                    <Share2 size={14} color={colors.primary} />
                    <Text style={{ color: colors.primary, ...TYPOGRAPHY.caption, marginLeft: SPACING.xs }}>Share</Text>
                  </PressableScale>
                  <PressableScale
                    onPress={() => { Haptics.selectionAsync(); openRateFlow(true); }}
                    style={[styles.changeRatingBtn, { backgroundColor: `${colors.primary}22` }]}
                  >
                    <Pencil size={14} color={colors.primary} />
                    <Text style={{ color: colors.primary, ...TYPOGRAPHY.caption, marginLeft: SPACING.xs }}>Change</Text>
                  </PressableScale>
                  <PressableScale
                    onPress={handleRemoveRating}
                    style={[styles.changeRatingBtn, { backgroundColor: `${colors.lost}1A`, paddingHorizontal: 10 }]}
                    accessibilityRole="button"
                    accessibilityLabel="Remove your rating"
                  >
                    <Trash2 size={14} color={colors.lost} />
                  </PressableScale>
              </View>
              )}
              {myRating.review ? (
                <Text style={[typography.caption, { marginTop: spacing.sm, lineHeight: 19 }]} numberOfLines={2}>
                  {myRating.review}
                </Text>
              ) : null}
              {predictionMessage && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border }}>
                  <Eye size={13} color={colors.textSecondary} />
                  <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.captionBold, flex: 1 }}>
                    {predictionMessage}
                  </Text>
                </View>
              )}
              {/* New-season nudge, kept to one short, plain-English line on
                  purpose (per the brief: low attention span for this kind
                  of "hey, something changed" prompt). Tapping it goes
                  straight into the season editor with only the new
                  season(s) shown expanded (see SeasonRatingModal), no
                  extra screen, no re-explaining what's new. */}
              {skippedSeasonNumbers.length > 0 && (
                <View style={{ marginTop: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border }}>
                  <TouchableOpacity
                    onPress={() => { Haptics.selectionAsync(); openRateFlow(true); }}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel={`Continue rating, ${ratedSeasonNumberList.length} of ${ratedSeasonNumberList.length + skippedSeasonNumbers.length} seasons rated`}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                      <Radio size={14} color={colors.primary} />
                      <Text style={{ color: colors.text, ...TYPOGRAPHY.captionBold, flex: 1 }}>Continue rating</Text>
                      <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.captionBold }}>
                        {ratedSeasonNumberList.length} of {ratedSeasonNumberList.length + skippedSeasonNumbers.length} seasons
                      </Text>
                      <ChevronRight size={16} color={colors.primary} />
                    </View>
                    <AnimatedProgressBar
                      progress={ratedSeasonNumberList.length / (ratedSeasonNumberList.length + skippedSeasonNumbers.length)}
                      colors={colors}
                      trackHeight={6}
                    />
                  </TouchableOpacity>
                </View>
              )}
              {airedSinceRatingNumbers.length > 0 && (
                <View style={{ marginTop: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border }}>
                  <TouchableOpacity
                    onPress={() => { Haptics.selectionAsync(); openRateFlow(true); }}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
                  >
                    <Radio size={14} color={colors.primary} />
                    <Text style={{ color: colors.text, ...TYPOGRAPHY.captionBold, flex: 1 }}>
                      {airedSinceRatingNumbers.length === 1
                        ? `New season's out. You've rated ${ratedSeasonNumberList.length}, there's ${realSeasons.length} now.`
                        : `${airedSinceRatingNumbers.length} new seasons are out since you rated this.`}
                    </Text>
                    <ChevronRight size={16} color={colors.primary} />
                  </TouchableOpacity>
                  {showSeasonExplainer && (
                    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: spacing.xs }}>
                      <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, flex: 1 }}>
                        We'll let you know here whenever a show you've rated gets new seasons.
                      </Text>
                      <TouchableOpacity onPress={dismissSeasonExplainer} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                        <Text style={{ color: colors.primary, ...TYPOGRAPHY.captionBold }}>Got it</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              )}
            </View>
            </MotiView>
          ) : (
            <MotiView
              key="rateCta"
              from={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              transition={{ type: 'timing', duration: 220 }}
            >
            <View>
              {/* Rate button, Moti-driven instead of the old plain
                  PressableScale: a quick spring squash on press, plus a
                  slow idle "breathe" loop so the button reads as tappable
                  even before anyone touches it. Both animations are just
                  declarative animate={} props, no manual Animated.Value
                  wiring needed. */}
              <Pressable
                onPressIn={() => setRatePressed(true)}
                onPressOut={() => setRatePressed(false)}
                onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); openRateFlow(false); }}
              >
                <MotiView
                  animate={{ scale: ratePressed ? 0.94 : 1 }}
                  transition={{ type: 'timing', duration: 110 }}
                >
                  <MotiView
                    from={{ scale: 1 }}
                    animate={{ scale: ratePressed ? 1 : [1, 1.025, 1] }}
                    transition={{ type: 'timing', duration: 1700, loop: !ratePressed }}
                  >
                    <LinearGradient
                      colors={[colors.primary, colors.primary]}
                      style={styles.rateButton}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 0 }}
                    >
                      <Star size={18} color="#fff" />
                      <Text style={styles.rateButtonText}>Rate this</Text>
                    </LinearGradient>
                  </MotiView>
                </MotiView>
              </Pressable>

              {!hasPrediction && (
                <PressableScale
                  onPress={() => { Haptics.selectionAsync(); setPredictionVisible(true); }}
                  style={{ alignSelf: 'center', marginTop: 10 }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: SPACING.md, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: colors.surface, backgroundColor: colors.surface }}>
                    <Eye size={13} color={colors.textSecondary} />
                    <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.captionBold }}>
                      Predict your rating
                    </Text>
                  </View>
                </PressableScale>
              )}
              {hasPrediction && (
                <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.micro, textAlign: 'center', marginTop: 10 }}>
                  🔮 Prediction locked in. You'll see how close you were once you rate this
                </Text>
              )}
            </View>
            </MotiView>
          )}
          </AnimatePresence>
        </View>

        {/* Overview, shown in full; no truncation, no Read more toggle. */}
        {overview ? (
          <View style={styles.section}>
            <Text style={typography.h2}>Overview</Text>
            <Text style={[typography.body, { marginTop: spacing.sm, lineHeight: 22, color: colors.textSecondary }]}>
              {overview}
            </Text>
          </View>
        ) : null}

        {/* Trailer button removed, trailer is now watched from the
            first tile in "Trailer & Photos" below instead of a
            standalone button here. */}

        {/* Episodes (TV only), moved to its own screen so a long episode
            list doesn't push the rest of this page down endlessly. */}
        {tmdbDetails?.seasons?.length > 0 && (
          <View style={styles.section}>
            <PressableScale
              onPress={() => {
                Haptics.selectionAsync();
                navigation.navigate('Episodes', {
                  tmdbId: content?.tmdbId,
                  seasons: tmdbDetails.seasons,
                  contentName: content?.name,
                  // Sum of every episode across every season, so the
                  // Episodes screen can show total watch time too instead
                  // of just a per-season breakdown.
                  totalRuntimeMinutes: content?.runtimeMinutes || tmdbDetails.runtimeMinutes || null,
                });
              }}
              style={[styles.episodesLinkRow, { backgroundColor: colors.surface, borderColor: colors.surface }]}
            >
              <View>
                <Text style={[typography.h2, { marginBottom: 2 }]}>Episodes</Text>
                <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption }}>
                  {tmdbDetails.runtimeLabel || `${tmdbDetails.seasons.length} season${tmdbDetails.seasons.length === 1 ? '' : 's'}`}
                </Text>
                {nextEpisodeDaysAway != null && (
                  <Text style={{ color: colors.primary, ...TYPOGRAPHY.captionBold, marginTop: 3 }}>
                    {nextEpisodeDaysAway <= 0
                      ? 'New episode out now'
                      : `Next episode in ${nextEpisodeDaysAway} day${nextEpisodeDaysAway === 1 ? '' : 's'}`}
                  </Text>
                )}
              </View>
              <ChevronRight size={20} color={colors.textSecondary} />
            </PressableScale>
          </View>
        )}

        {/* Where to watch, region set in Settings, defaults to US until
            the user picks one. Renders nothing if there's no data for this
            title/region rather than an empty section (see getWatchProviders). */}
        {watchProviders && (watchProviders.flatrate.length > 0 || watchProviders.rent.length > 0 || watchProviders.buy.length > 0) && (
          <View style={styles.section}>
            <Text style={[typography.h2, { marginBottom: spacing.sm }]}>Where to Watch</Text>
            {[
              { label: 'Stream', list: watchProviders.flatrate },
              { label: 'Rent', list: watchProviders.rent },
              { label: 'Buy', list: watchProviders.buy },
            ].filter((group) => group.list.length > 0).map((group) => (
              <View key={group.label} style={{ marginBottom: spacing.sm }}>
                <Text style={[typography.caption, { marginBottom: spacing.xs }]}>{group.label}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                  {group.list.map((p) => (
                    <View key={p.id} style={{ alignItems: 'center', width: 56 }}>
                      {p.logoUrl ? (
                        <Image
                          source={{ uri: p.logoUrl }}
                          style={{ width: 44, height: 44, borderRadius: radius.md }}
                          contentFit="cover"
                          transition={150}
                          cachePolicy="memory-disk"
                        />
                      ) : (
                        <View style={{ width: 44, height: 44, borderRadius: radius.md, backgroundColor: colors.surface }} />
                      )}
                      <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.overline, marginTop: 3, textAlign: 'center' }} numberOfLines={2}>
                        {p.name}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            ))}
            {watchProviders.link && (
              <TouchableOpacity
                onPress={() => Linking.openURL(watchProviders.link)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: spacing.xs }}
              >
                <ExternalLink size={11} color={colors.textSecondary} />
                <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.overline }}>Watch data provided by JustWatch</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* Featured in lists you follow */}
        {featuredInLists.length > 0 && (
          <View style={styles.section}>
            <Text style={[typography.h2, { marginBottom: spacing.sm }]}>Featured in Lists You Follow</Text>
            {featuredInLists.map((list) => (
              <PressableScale
                key={list.id}
                onPress={() => { Haptics.selectionAsync(); navigation.navigate('ListDetail', { listId: list.id }); }}
                style={[styles.episodesLinkRow, { backgroundColor: colors.surface, borderColor: colors.surface, marginBottom: spacing.sm }]}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flex: 1 }}>
                  <ListVideo size={18} color={colors.primary} />
                  <View style={{ flex: 1 }}>
                    <Text style={[typography.body, { fontFamily: 'Nunito-Bold' }]} numberOfLines={1}>{list.title}</Text>
                    {/* Owner attribution, ownerName/ownerPhotoURL are
                        already stored on every list doc (see createList in
                        db.js) and come through on getFollowedListsFeaturing
                        for free, no extra fetch needed. */}
                    {!!(list.ownerName) && (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
                        {list.ownerPhotoURL ? (
                          <Image
                            source={{ uri: list.ownerPhotoURL }}
                            style={{ width: 14, height: 14, borderRadius: 7 }}
                            contentFit="cover"
                            cachePolicy="memory-disk"
                          />
                        ) : (
                          <User size={11} color={colors.textSecondary} />
                        )}
                        <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.overline }} numberOfLines={1}>
                          {list.ownerName}
                        </Text>
                      </View>
                    )}
                  </View>
                </View>
                <ChevronRight size={18} color={colors.textSecondary} />
              </PressableScale>
            ))}
          </View>
        )}

        {/* Cast */}
        <AnimatePresence exitBeforeEnter>
          <MotiView
            key={tmdbReady ? 'cast-real' : 'cast-skeleton'}
            from={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ type: 'timing', duration: 220 }}
          >
        {!tmdbReady ? (
          <View style={styles.section}>
            <SkeletonBlock style={{ width: 100, height: 18, marginBottom: spacing.sm }} />
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              {[0, 1, 2, 3, 4].map((i) => (
                <View key={i} style={{ alignItems: 'center', width: 64 }}>
                  <SkeletonBlock style={{ width: 64, height: 64, borderRadius: 32, marginBottom: 6 }} />
                  <SkeletonBlock style={{ width: '80%', height: 9, borderRadius: 4 }} />
                </View>
              ))}
            </View>
          </View>
        ) : tmdbDetails?.cast?.length > 0 && (
          <View style={styles.section}>
            <Text style={[typography.h2, { marginBottom: spacing.sm }]}>Cast</Text>

            {!!tmdbDetails.director && (
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => tmdbDetails.directorId && openActor({ id: tmdbDetails.directorId, name: tmdbDetails.director, profileUrl: tmdbDetails.directorProfileUrl }, 'Directing')}
                style={{ flexDirection: 'row', alignItems: 'center', marginBottom: spacing.md, gap: 10 }}
              >
                {tmdbDetails.directorProfileUrl ? (
                  <Image
                    source={{ uri: tmdbDetails.directorProfileUrl }}
                    style={{ width: 40, height: 40, borderRadius: RADIUS.lg, backgroundColor: colors.surface }}
                    contentFit="cover"
                    transition={200}
                    cachePolicy="memory-disk"
                  />
                ) : (
                  <View style={{ width: 40, height: 40, borderRadius: RADIUS.lg, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }}>
                    <User size={18} color={colors.textSecondary} />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.overline }}>DIRECTOR</Text>
                  <Text style={{ color: colors.text, ...TYPOGRAPHY.bodySmallBold }}>{tmdbDetails.director}</Text>
                </View>
                {tmdbDetails.directorId && (
                  <FollowButton
                    size="sm"
                    isFollowing={followedPersonIds.has(String(tmdbDetails.directorId))}
                    busy={followBusyPersonId === String(tmdbDetails.directorId)}
                    onToggle={() => toggleFollowPerson({ id: tmdbDetails.directorId, name: tmdbDetails.director, profileUrl: tmdbDetails.directorProfileUrl }, 'Directing')}
                  />
                )}
              </TouchableOpacity>
            )}

            <FlatList
              horizontal
              data={tmdbDetails.cast}
              keyExtractor={castKeyExtractor}
              getItemLayout={getCastItemLayout}
              renderItem={renderCastItem}
              showsHorizontalScrollIndicator={false}
              removeClippedSubviews={Platform.OS === 'android'}
              initialNumToRender={5}
              maxToRenderPerBatch={4}
              updateCellsBatchingPeriod={40}
              windowSize={4}
              style={styles.horizontalCarousel}
              contentContainerStyle={styles.horizontalCarouselContent}
            />
          </View>
        )}
          </MotiView>
        </AnimatePresence>

        {/* Photo gallery */}
        <AnimatePresence exitBeforeEnter>
          <MotiView
            key={tmdbReady ? 'gallery-real' : 'gallery-skeleton'}
            from={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ type: 'timing', duration: 220 }}
          >
        {!tmdbReady ? (
          <View style={styles.section}>
            <SkeletonBlock style={{ width: 100, height: 18, marginBottom: spacing.sm }} />
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <SkeletonBlock style={{ width: 220, height: 130, borderRadius: RADIUS.md }} />
              <SkeletonBlock style={{ width: 220, height: 130, borderRadius: RADIUS.md }} />
            </View>
          </View>
        ) : (tmdbDetails?.trailerKey || tmdbDetails?.images?.length > 0) && (
          <View style={styles.section}>
            <Text style={[typography.h2, { marginBottom: spacing.sm }]}>
              {tmdbDetails?.trailerKey ? 'Trailer & Photos' : 'Photos'}
            </Text>
            <FlatList
              horizontal
              data={galleryItems}
              keyExtractor={galleryKeyExtractor}
              getItemLayout={getGalleryItemLayout}
              renderItem={renderGalleryItem}
              showsHorizontalScrollIndicator={false}
              removeClippedSubviews={Platform.OS === 'android'}
              initialNumToRender={3}
              maxToRenderPerBatch={3}
              updateCellsBatchingPeriod={40}
              windowSize={4}
              style={styles.horizontalCarousel}
              contentContainerStyle={styles.horizontalCarouselContent}
            />
          </View>
        )}
          </MotiView>
        </AnimatePresence>

        {/* Rating breakdown, grouped with a proper header now, matching every
            other section instead of dropping in unlabeled. */}
        {ratings.length > 0 && (
          <View style={styles.section}>
            <Text style={[typography.h2, { marginBottom: spacing.sm }]}>Rating Breakdown</Text>
            <RatingHistogram ratings={ratings} />
          </View>
        )}

        {/* Recommended titles */}
        {tmdbDetails?.recommendations?.length > 0 && (
          <View style={styles.section}>
            <Text style={[typography.h2, { marginBottom: spacing.sm }]}>You Might Also Like</Text>
            <FlatList
              horizontal
              data={tmdbDetails.recommendations}
              keyExtractor={recommendationKeyExtractor}
              getItemLayout={getRecommendationItemLayout}
              renderItem={renderRecommendationItem}
              showsHorizontalScrollIndicator={false}
              removeClippedSubviews={Platform.OS === 'android'}
              initialNumToRender={5}
              maxToRenderPerBatch={4}
              updateCellsBatchingPeriod={40}
              windowSize={4}
              style={styles.horizontalCarousel}
              contentContainerStyle={styles.horizontalCarouselContent}
            />
          </View>
        )}

        {/* Tags, supplementary metadata, demoted to the bottom so it doesn't
            compete with the actual content (it was previously sitting between
            Episodes and the Trailer button with no clear purpose). */}
        {tmdbDetails?.keywords?.length > 0 && (
          <View style={[styles.section, { marginBottom: spacing.md }]}>
            <Text style={[typography.caption, { marginBottom: spacing.xs }]}>Tags</Text>
            <View style={styles.keywordsRow}>
              {tmdbDetails.keywords.map((k) => (
                <TouchableOpacity
                  key={k.id}
                  activeOpacity={0.7}
                  onPress={() => openKeywordTag(k)}
                  style={[styles.keywordChip, { backgroundColor: `${colors.tertiary}14`, borderColor: `${colors.tertiary}33` }]}
                >
                  <Text style={[styles.keywordText, { color: colors.tertiary }]}>{k.name}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {/* Reviews, public + friends in one place, with filters */}
        <View style={styles.section}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm }}>
            <Text style={typography.h2}>Reviews ({filteredRatings.length})</Text>
            <View>
              <TouchableOpacity
                onPress={() => { Haptics.selectionAsync(); setSortMenuOpen((o) => !o); }}
                style={[styles.filterChip, { backgroundColor: colors.surface, borderColor: colors.surface }]}
              >
                <ArrowUpDown size={12} color={colors.textSecondary} />
                <Text style={[styles.filterChipText, { color: colors.textSecondary, marginLeft: 4 }]}>
                  {{ liked: 'Most liked', newest: 'Newest', highest: 'Highest', lowest: 'Lowest' }[reviewSort]}
                </Text>
              </TouchableOpacity>
              {sortMenuOpen && (
                <View style={[styles.sortMenu, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
                  {[
                    { key: 'liked', label: 'Most liked' },
                    { key: 'newest', label: 'Newest' },
                    { key: 'highest', label: 'Highest rated' },
                    { key: 'lowest', label: 'Lowest rated' },
                  ].map((opt) => (
                    <TouchableOpacity
                      key={opt.key}
                      onPress={() => { Haptics.selectionAsync(); setReviewSort(opt.key); setSortMenuOpen(false); }}
                      style={styles.sortMenuItem}
                    >
                      <Text style={{ color: reviewSort === opt.key ? colors.primary : colors.text, ...TYPOGRAPHY.captionBold }}>
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>
          </View>

          <View style={styles.filterRow}>
            <TouchableOpacity
              style={[
                styles.filterChip,
                { backgroundColor: colors.surface, borderColor: colors.surface },
                reviewFilter === 'all' && { backgroundColor: colors.primary, borderColor: colors.primary },
              ]}
              onPress={() => { Haptics.selectionAsync(); setReviewFilter('all'); }}
            >
              <Text style={[styles.filterChipText, { color: colors.textSecondary }, reviewFilter === 'all' && styles.filterChipTextActive]}>Everyone</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.filterChip,
                { backgroundColor: colors.surface, borderColor: colors.surface },
                reviewFilter === 'friends' && { backgroundColor: colors.primary, borderColor: colors.primary },
              ]}
              onPress={() => { Haptics.selectionAsync(); setReviewFilter('friends'); }}
            >
              <Users size={12} color={reviewFilter === 'friends' ? '#fff' : colors.textSecondary} />
              <Text style={[styles.filterChipText, { color: colors.textSecondary }, reviewFilter === 'friends' && styles.filterChipTextActive]}> Friends</Text>
            </TouchableOpacity>
            <View style={{ flex: 1 }} />
            <TouchableOpacity
              style={[
                styles.filterChip,
                { backgroundColor: colors.surface, borderColor: colors.surface },
                !hideSpoilers && { backgroundColor: colors.primary, borderColor: colors.primary },
              ]}
              onPress={() => { Haptics.selectionAsync(); setHideSpoilers((h) => !h); }}
            >
              {hideSpoilers ? (
                <EyeOff size={12} color={!hideSpoilers ? '#fff' : colors.textSecondary} />
              ) : (
                <Eye size={12} color={!hideSpoilers ? '#fff' : colors.textSecondary} />
              )}
              <Text style={[styles.filterChipText, { color: colors.textSecondary }, !hideSpoilers && styles.filterChipTextActive]}>
                {' '}{hideSpoilers ? 'Spoilers hidden' : 'Spoilers shown'}
              </Text>
            </TouchableOpacity>
          </View>

          {visibleRatings.map((r) => (
            <ReviewCard
              key={r.id}
              rating={r}
              contentId={contentId}
              isMine={r.userId === user?.uid}
              onEdited={reload}
              navigation={navigation}
            />
          ))}
          {filteredRatings.length === 0 && (
            <Text style={[typography.caption, { marginBottom: spacing.xl }]}>
              {ratings.length === 0
                ? 'No one has rated this yet. Be the first.'
                : 'No reviews match this filter.'}
            </Text>
          )}
          {filteredRatings.length > visibleReviewCount && (
            <PressableScale
              onPress={() => { Haptics.selectionAsync(); setVisibleReviewCount((n) => n + 10); }}
              style={[styles.loadMoreBtn, { borderColor: colors.surface, backgroundColor: colors.surface }]}
            >
              <Text style={{ color: colors.primary, ...TYPOGRAPHY.captionBold }}>
                Load {Math.min(10, filteredRatings.length - visibleReviewCount)} more review{Math.min(10, filteredRatings.length - visibleReviewCount) === 1 ? '' : 's'}
              </Text>
            </PressableScale>
          )}
        </View>
      </Animated.View>

            <PredictionModal
              visible={predictionVisible}
              onPredict={(predicted) => {
                setPredictionVisible(false);
                if (user?.uid) {
                  savePrediction(user.uid, contentId, predicted)
                    .then(() => {
                      setHasPrediction(true);
                      setToast({ icon: 'Sparkles', title: 'Prediction saved!', subtitle: `We'll let you know how close ${predicted} was once you rate this.` });
                    })
                    .catch(() => {});
                }
              }}
              onSkip={() => setPredictionVisible(false)}
            />

            <RecommendModal
              visible={recommendVisible}
              onClose={() => setRecommendVisible(false)}
              sender={user}
              content={{ id: contentId, name: content?.name, thumbnailUrl: content?.thumbnailUrl }}
            />

            <AttachToChatModal
              visible={attachToChatVisible}
              onClose={() => setAttachToChatVisible(false)}
              navigation={navigation}
              sender={user}
              content={{
                contentId,
                name: content?.name,
                thumbnailUrl: content?.thumbnailUrl || null,
                year: content?.year || null,
                genres: content?.genres || [],
                mediaType: content?.mediaType || null,
              }}
            />

            <RateModal
              visible={modalVisible}
              initialRating={editingRating && myRating ? myRating.stars : 5.0}
              initialVisibility={editingRating && myRating ? (myRating.visibility || 'everyone') : 'everyone'}
              initialVisibilityUserIds={editingRating && myRating ? (myRating.visibilityUserIds || []) : []}
              onSubmit={submitRating}
              onCancel={() => { setModalVisible(false); setEditingRating(false); }}
            />

            <RateChoiceModal
              visible={rateChoiceVisible}
              onWholeShow={() => { setRateChoiceVisible(false); setModalVisible(true); }}
              onPerSeason={() => { setRateChoiceVisible(false); setSeasonModalVisible(true); }}
              onCancel={() => { setRateChoiceVisible(false); setEditingRating(false); }}
            />

            <SeasonRatingModal
              visible={seasonModalVisible}
              seasons={rateFlowSeasons}
              initialSeasonRatings={editingRating ? myRating?.seasonRatings : null}
              newSeasonNumbers={editingRating ? rateFlowNewSeasonNumbers : []}
              avgEpisodeMinutes={rateFlowAvgMinutes}
              initialVisibility={editingRating && myRating ? (myRating.visibility || 'everyone') : 'everyone'}
              initialVisibilityUserIds={editingRating && myRating ? (myRating.visibilityUserIds || []) : []}
              onSubmit={(payload) => { setSeasonModalVisible(false); submitRating(payload); }}
              onCancel={() => { setSeasonModalVisible(false); setEditingRating(false); }}
            />

            <ShareCardModal
              visible={shareCardVisible}
              onClose={() => setShareCardVisible(false)}
              variant="rating"
              content={content}
              stars={myRating?.stars}
              userName={user?.displayName || 'Someone'}
            />

            <PreviewPeek
              visible={previewVisible}
              kind={previewKind}
              data={previewData}
              onClose={() => setPreviewVisible(false)}
              onOpenTitle={(item) => handleSelectRecommendation(item)}
              onOpen={() => {
                if (previewKind === 'person' && previewRaw) openActor(previewRaw);
                else if (previewKind === 'title' && previewRaw) handleSelectRecommendation(previewRaw);
              }}
            />

            <AddToListSheet
              visible={addToListVisible}
              onClose={() => setAddToListVisible(false)}
              content={{ id: contentId, name: content?.name, thumbnailUrl: content?.thumbnailUrl, mediaType: content?.mediaType, year: content?.year }}
              uid={user?.uid}
            />
      </Animated.ScrollView>

      {/* These four are plain absolutely-positioned Views, not real RN
          <Modal>s (unlike everything above, and the lightbox/trailer
          below), so unlike those, WHERE they sit in the tree actually
          matters for how they render. They used to live up inside
          Animated.ScrollView along with the real modals, which meant
          their "position: absolute" was relative to the scrollable
          content itself rather than the screen: on a page this long,
          that put them well outside the visible viewport for most scroll
          positions (a top-anchored one could still coincidentally land
          in view depending on scroll; XPGainToast's bottom-anchored
          position needed the bottom of the whole multi-thousand-pixel
          page to be near the viewport, which is basically never, hence
          not appearing at all). Living here, as ScrollView's sibling
          instead of its child, they're positioned relative to the actual
          screen regardless of scroll position. */}
      <SimpleToast message={toast} onClose={() => setToast(null)} />
      <XPGainToast gain={xpGain} onDone={() => setXpGain(null)} />
      <BadgeToast
        badges={newlyUnlockedBadges}
        onClose={() => setNewlyUnlockedBadges([])}
        variant="unlock"
      />
      <BadgeToast
        badges={upgradedBadges}
        onClose={() => setUpgradedBadges([])}
        variant="upgrade"
      />

      {/* Photo lightbox, tapping a gallery image opens it enlarged, with
          pinch/double-tap zoom (LightboxPage above) and swipe-between-photos
          via a plain pagingEnabled ScrollView. No third-party gallery
          library, see the LightboxPage comment above for why. */}
      <Modal
        visible={lightboxIndex !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setLightboxIndex(null)}
      >
        <View style={styles.lightboxBackdrop}>
          {lightboxIndex !== null && (
            <>
              <ScrollView
                ref={lightboxScrollRef}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                scrollEnabled={!lightboxZoomed}
                onMomentumScrollEnd={(e) => {
                  const idx = Math.round(e.nativeEvent.contentOffset.x / LIGHTBOX_WIDTH);
                  setLightboxIndex(idx);
                }}
              >
                {(tmdbDetails?.images || []).map((uri, i) => (
                  <LightboxPage key={i} uri={uri} onZoomChange={setLightboxZoomed} />
                ))}
              </ScrollView>
              <TouchableOpacity
                style={styles.lightboxClose}
                onPress={() => { setLightboxIndex(null); setLightboxZoomed(false); }}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <X size={26} color="#fff" />
              </TouchableOpacity>
              {(tmdbDetails?.images?.length || 0) > 1 && (
                <View style={styles.lightboxCounterWrap} pointerEvents="none">
                  <Text style={styles.lightboxCounter}>{lightboxIndex + 1} / {tmdbDetails.images.length}</Text>
                </View>
              )}
            </>
          )}
        </View>
      </Modal>

      <TrailerPlayerModal
        visible={trailerVisible}
        trailerKey={tmdbDetails?.trailerKey}
        onClose={() => setTrailerVisible(false)}
      />

      </KeyboardScreen>
    </View>
          );
        }
