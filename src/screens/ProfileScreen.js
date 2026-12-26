import { tabSwipeGuardProps } from '../services/tabSwipeLock';
import React, { useState, useCallback, useLayoutEffect, useEffect, useRef, useMemo } from 'react';
import {
  View, Text, ScrollView, FlatList, Pressable, TouchableOpacity,
  Image, Alert, Dimensions, StyleSheet, ActivityIndicator, AppState, RefreshControl,
} from 'react-native';
import { MotiView } from 'moti';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Settings, Film, Star, Calendar, Share2, UserPlus, RefreshCw, ListMusic, ChevronRight, Swords,
} from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useFocusEffect } from '@react-navigation/native';
import { auth } from '../services/firebase';
import {
  getUserRatings, ensureUserProfile, getFriends, getWatchlist, getFollowedPeople,
  updateContentRuntime, getUserProfile, reconcileFriendCount,
} from '../services/db';
import { getRuntimeMinutes } from '../services/tmdb';
import { useThemeColors } from '../theme/palette';
import { shadow, TYPOGRAPHY, SPACING, RADIUS } from '../theme/tokens';
import RatingBadge from '../components/RatingBadge';
import RatingHistogram from '../components/RatingHistogram';
import BadgeShelf from '../components/BadgeShelf';
import BadgeToast from '../components/BadgeToast';
import { checkAndAwardBadges, refreshLegacyBadgeData } from '../services/badges';
import StatNumber from '../components/StatNumber';
import { StatSkeleton, BioSkeleton, TasteCardSkeleton, HistogramSkeleton, PosterRowSkeleton } from '../components/ProfileSkeletons';
import { SkeletonBlock } from '../components/Skeleton';
import ProfileCompletionCard from '../components/ProfileCompletionCard';
import InviteFriendsModal from '../components/InviteFriendsModal';
import ShareCardModal from '../components/ShareCardModal';
import { computeProfileCompletion, PROFILE_CELEBRATED_KEY, BIO_SET_KEY } from '../services/profileCompletion';
import AccountSwitchDropdown from '../components/AccountSwitchDropdown';
import { MorphSource, goDetail } from '../components/CardMorph';
import { isFullyRated, countedRuntimeMinutes } from '../services/seasonRatings';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const GRID_GAP = 10;
const GRID_COLUMNS = 3;
const SCREEN_PADDING = 20;
const POSTER_WIDTH = (SCREEN_WIDTH - SCREEN_PADDING * 2 - GRID_GAP * (GRID_COLUMNS - 1)) / GRID_COLUMNS;
const PREVIEW_COUNT = 10;
// Module-level (not recreated every render), purely a display formatter,
// no reason for it to live inside the component.
const formatHours = (n) => (n >= 1000 ? `${(n / 1000).toFixed(2)}k` : String(n));
const AVATAR_SIZE = 92;
const BACKDROP_HEIGHT = 150;

export const PROFILE_CACHE_KEY = (uid) => `profile_snapshot_${uid}`;

// Any account created before this date keeps the "Refresh your ratings"
// icon forever (see the joinedAt check below), this feature only matters
// for accounts old enough to have data that predates it, so there's no
// reason to ever grant it to a new signup.
const LEGACY_REFRESH_CUTOFF = new Date('2026-08-25T00:00:00Z');

const ICON_MAP = { 'film-outline': Film, 'star-outline': Star, 'calendar-outline': Calendar };

export default function ProfileScreen({ navigation }) {
  const colors = useThemeColors();
  const [myRatings, setMyRatings] = useState([]);
  const [user, setUser] = useState(auth.currentUser);
  const [friendCount, setFriendCount] = useState(0);
  const [newlyUnlockedBadges, setNewlyUnlockedBadges] = useState([]);
  const [upgradedBadges, setUpgradedBadges] = useState([]);
  const [badgeCount, setBadgeCount] = useState(null);
  const [watchlist, setWatchlist] = useState([]);
  // Each of these tracks whether its OWN section has real data yet, so the
  // stats row / taste card / histogram / ratings row / watchlist row can
  // each swap from skeleton to content independently instead of all
  // waiting on the slowest of the three fetches.
  const [ratingsLoaded, setRatingsLoaded] = useState(false);
  const [friendsLoaded, setFriendsLoaded] = useState(false);
  const [followedCount, setFollowedCount] = useState(0);
  const [followedCountLoaded, setFollowedCountLoaded] = useState(false);
  const [watchlistLoaded, setWatchlistLoaded] = useState(false);
  const [bio, setBio] = useState('');
  const [bioEverSet, setBioEverSet] = useState(false);
  const [celebrating, setCelebrating] = useState(false);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [shareCardVisible, setShareCardVisible] = useState(false);
  const [inviteVisible, setInviteVisible] = useState(false);
  const [username, setUsername] = useState('');

  // "My Top 10 of {year}" share card, highest-rated titles rated THIS
  // calendar year (not all-time), since that's the shareable, seasonal
  // hook people actually post ("my year in movies"). Computed up here
  // (rather than lower in the component) so the header's share button,
  // registered via useLayoutEffect right below, can reference it.
  const currentYear = new Date().getFullYear();
  const topTenThisYear = useMemo(() => myRatings
    .filter((r) => {
      const d = r.rating?.createdAt?.toDate
        ? r.rating.createdAt.toDate()
        : r.rating?.createdAt?.seconds
          ? new Date(r.rating.createdAt.seconds * 1000)
          : null;
      return d && d.getFullYear() === currentYear;
    })
    .sort((a, b) => (b.rating.stars || 0) - (a.rating.stars || 0))
    .slice(0, 10)
    .map((r) => ({ contentId: r.content.id, thumbnailUrl: r.content.thumbnailUrl, name: r.content.name })),
  [myRatings, currentYear]);

  const liveLoadedRef = useRef(false);
  const celebratedThisSessionRef = useRef(false);
  const cacheRef = useRef({});

  const [refreshEligible, setRefreshEligible] = useState(false);
  const [refreshRunning, setRefreshRunning] = useState(false);

  const runLegacyRefresh = useCallback(() => {
    if (!user || refreshRunning) return;
    Alert.alert(
      'Refresh your ratings?',
      "This scans everything you've rated and watchlisted and re-fetches missing data so your badges catch up. It can take a minute. You can run it again any time.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Refresh',
          onPress: async () => {
            setRefreshRunning(true);
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            try {
              const { titlesUpdated } = await refreshLegacyBadgeData(user.uid);
              loadLiveData(); // force Profile's own data to re-read fresh, not the just-invalidated cache
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              Alert.alert('Done', `Updated ${titlesUpdated} title${titlesUpdated === 1 ? '' : 's'}. Your badges are refreshed.`);
            } catch (err) {
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
              Alert.alert("Couldn't refresh", err.message || 'Something went wrong. Try again in a bit.');
            } finally {
              setRefreshRunning(false);
            }
          },
        },
      ]
    );
  }, [user, refreshRunning]);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: profileLoaded && username ? `@${username}` : 'Profile',
      headerTitle: () => (
        profileLoaded && username ? (
          <AccountSwitchDropdown
            displayName={`@${username}`}
            colors={colors}
            navigation={navigation}
            textStyle={{ ...TYPOGRAPHY.title, color: colors.text }}
          />
        ) : (
          <Text style={{ ...TYPOGRAPHY.title, color: colors.text }}>Profile</Text>
        )
      ),
      headerRight: () => (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          {refreshEligible && (
            <TouchableOpacity
              onPress={runLegacyRefresh}
              disabled={refreshRunning}
              style={{ padding: 6, opacity: refreshRunning ? 0.5 : 1 }}
              activeOpacity={0.7}
            >
              {refreshRunning
                ? <ActivityIndicator size="small" color={colors.text} />
                : <RefreshCw size={19} color={colors.text} />}
            </TouchableOpacity>
          )}
          <TouchableOpacity
            onPress={() => { Haptics.selectionAsync(); setInviteVisible(true); }}
            style={{ padding: 6 }}
            activeOpacity={0.7}
          >
            <UserPlus size={20} color={colors.text} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => {
              Haptics.selectionAsync();
              if (topTenThisYear.length === 0) {
                Alert.alert('Nothing to share yet', `Rate a few titles this year to build your ${currentYear} Top 10.`);
                return;
              }
              setShareCardVisible(true);
            }}
            style={{ padding: 6 }}
            activeOpacity={0.7}
          >
            <Share2 size={20} color={colors.text} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => navigation.navigate('Settings')} style={{ padding: 6 }} activeOpacity={0.7}>
            <Settings size={21} color={colors.text} />
          </TouchableOpacity>
        </View>
      ),
    });
  }, [navigation, colors, topTenThisYear.length, currentYear, refreshEligible, refreshRunning, runLegacyRefresh, profileLoaded, username]);

  useEffect(() => {
    if (!user) return;
    AsyncStorage.getItem(PROFILE_CACHE_KEY(user.uid)).then((raw) => {
      if (!raw || liveLoadedRef.current) return;
      try {
        const cached = JSON.parse(raw);
        // A cache hit means there's real content to show, so mark every
        // section loaded now, the live fetch below still runs and will
        // silently refresh each one in place, but nobody should see a
        // skeleton flash behind data we already have.
        setMyRatings(cached.myRatings || []);
        setRatingsLoaded(true);
        setFriendCount(cached.friendCount ?? 0);
        setFriendsLoaded(true);
        setFollowedCount(cached.followedCount ?? 0);
        setFollowedCountLoaded(true);
        setWatchlist(cached.watchlist || []);
        setWatchlistLoaded(true);
        cacheRef.current = cached;
      } catch {
        // corrupt cache, ignore, live fetch will populate normally
      }
    });
  }, [user?.uid]);

  // Bio/username get their own, separate cache-restore, deliberately NOT
  // gated on liveLoadedRef the way ratings/friends/watchlist above are.
  // That shared gate is exactly why bio was going blank on a normal app
  // open: it's a race between this AsyncStorage read and the live
  // ratings fetch elsewhere, and whichever happens to finish first
  // decides whether this whole block runs at all, if the live fetch won
  // that race, bio's cached value never got applied, and the only thing
  // that ever set it after that was the live profile fetch itself
  // finishing (or a manual pull-to-refresh forcing that fetch to run
  // again). The cached bio should show unconditionally, every time,
  // independent of whatever else is in flight, the live fetch's only
  // job is to update it if it's actually changed, not to gate whether
  // the cached value gets shown in the first place.
  useEffect(() => {
    if (!user) return;
    console.log('[bio-debug] effect firing for uid', user.uid);
    AsyncStorage.getItem(PROFILE_CACHE_KEY(user.uid)).then((raw) => {
      console.log('[bio-debug] raw cache value:', raw ? raw.slice(0, 200) : raw);
      if (!raw) return;
      try {
        const cached = JSON.parse(raw);
        console.log('[bio-debug] parsed, bio in cached?', "'bio' in cached ->", 'bio' in cached, 'value:', cached.bio);
        // Older cache snapshots (written before this existed) won't have
        // a `bio` key at all, that's the only case this skips, since
        // there's nothing cached yet to show.
        if ('bio' in cached) {
          setBio(cached.bio || '');
          if (cached.username) setUsername(cached.username);
          setRefreshEligible(!!cached.refreshEligible);
          setProfileLoaded(true);
        }
        cacheRef.current = { ...cacheRef.current, ...cached };
      } catch {
        // corrupt cache, ignore, live fetch will populate normally
      }
    });
  }, [user?.uid]);

  // Badge checks are cheap and meant to catch anything that crossed a
  // threshold outside the rating flow itself (e.g. a friend-count badge),
  // this alone still runs on every visit to this tab. It's the *stats
  // themselves* (ratings/friends/watchlist/bio below) that no longer
  // refetch on every focus, see loadLiveData.
  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      let cancelled = false;
      checkAndAwardBadges(user.uid, { includeHarshCritic: true })
        .then(({ newlyUnlocked, upgraded }) => {
          if (cancelled) return;
          if (newlyUnlocked.length) setNewlyUnlockedBadges(newlyUnlocked);
          if (upgraded?.length) setUpgradedBadges(upgraded);
        })
        .catch(() => {});
      return () => { cancelled = true; };
    }, [user?.uid])
  );

  // The actual Firestore reads for ratings/friends/watchlist/bio,
  // deliberately NOT tied to tab focus any more. Rating something, adding
  // to a watchlist, or any other stat change used to trigger a refetch the
  // instant you tabbed back to Profile; now only three things do:
  // 1) this screen's first mount this app session (right below),
  // 2) the app itself coming back to the foreground (AppState effect),
  // 3) the user's own pull-to-refresh (handlePullRefresh, wired to the
  //    ScrollView below).
  const loadLiveData = useCallback(() => {
    if (!user) return Promise.resolve();

    const persistPartial = (partial) => {
      cacheRef.current = { ...cacheRef.current, ...partial };
      console.log('[bio-debug] writing cache, partial:', JSON.stringify(partial).slice(0, 200));
      AsyncStorage.setItem(PROFILE_CACHE_KEY(user.uid), JSON.stringify(cacheRef.current)).catch((e) => console.log('[bio-debug] write FAILED', e));
    };

    const ratingsP = getUserRatings(user.uid).then((ratings) => {
      liveLoadedRef.current = true;
      setMyRatings(ratings);
      setRatingsLoaded(true);
      persistPartial({ myRatings: ratings });
    }).catch(() => setRatingsLoaded(true));

    const friendsP = getFriends(user.uid).then((friends) => {
      setFriendCount(friends.length);
      setFriendsLoaded(true);
      persistPartial({ friendCount: friends.length });
      // Fixes the denormalized friendCount OTHER people see on your public
      // profile if it's ever drifted, quiet, no-op if already correct.
      reconcileFriendCount(user.uid).catch(() => {});
    }).catch(() => setFriendsLoaded(true));

    const followedP = getFollowedPeople(user.uid).then((people) => {
      setFollowedCount(people.length);
      setFollowedCountLoaded(true);
      persistPartial({ followedCount: people.length });
    }).catch(() => setFollowedCountLoaded(true));

    const watchlistP = getWatchlist(user.uid).then((wl) => {
      setWatchlist(wl);
      setWatchlistLoaded(true);
      persistPartial({ watchlist: wl });
    }).catch(() => setWatchlistLoaded(true));

    const profileP = AsyncStorage.getItem(BIO_SET_KEY(user.uid))
      .then((flag) => { if (flag === 'true') setBioEverSet(true); })
      .catch(() => {})
      .then(() => getUserProfile(user.uid))
      .then((profile) => {
        // Accounts created before this feature shipped get it permanently
        // (a plain date check against the real Firebase Auth signup
        // timestamp every account already has, not a Firestore flag some
        // admin has to flip per-account.
        const joined = profile?.joinedAt ? new Date(profile.joinedAt) : null;
        const eligible = !!joined && joined < LEGACY_REFRESH_CUTOFF;
        setRefreshEligible(eligible);
        const nextBio = profile?.bio;
        // A cold-start Firestore read can occasionally come back before the
        // SDK has fully synced with the server, if that happens, it must
        // not be trusted over a bio we already know is real from the local
        // cache. Only apply it if there's actually something to show, or if
        // there's no cached bio to protect in the first place (a genuinely
        // new/blank profile, or the user intentionally cleared their bio,
        // which itself updates the cache immediately via persistPartial in
        // ProfileSettingsScreen, so by the time that race could happen here
        // again, the cache already agrees it's blank).
        if (nextBio) {
          setBio(nextBio);
        } else if (!cacheRef.current?.bio) {
          setBio('');
        }
        if (profile?.username) setUsername(profile.username);
        if (nextBio) {
          setBioEverSet(true);
          AsyncStorage.setItem(BIO_SET_KEY(user.uid), 'true').catch(() => {});
        }
        // Only now do we actually know whether the bio/photo are really
        // missing, the completion card used to flash "add a bio" for a
        // beat on every load because it rendered off the initial empty
        // state before this resolved. Gate the card on this instead.
        setProfileLoaded(true);
        persistPartial({ bio: nextBio || cacheRef.current?.bio || '', username: profile?.username || null, refreshEligible: eligible });

        const { isComplete } = computeProfileCompletion({ hasPhoto: !!user.photoURL, hasBio: !!nextBio || bioEverSet });
        if (!isComplete || celebratedThisSessionRef.current) return;
        return AsyncStorage.getItem(PROFILE_CELEBRATED_KEY(user.uid)).then((flag) => {
          if (flag === 'true') return;
          celebratedThisSessionRef.current = true;
          AsyncStorage.setItem(PROFILE_CELEBRATED_KEY(user.uid), 'true').catch(() => {});
          setCelebrating(true);
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          setTimeout(() => setCelebrating(false), 3200);
        });
      })
      .catch(() => setProfileLoaded(true));

    return Promise.all([ratingsP, friendsP, followedP, watchlistP, profileP]);
  }, [user?.uid, bioEverSet]);

  const initialLoadDoneRef = useRef(false);
  useEffect(() => {
    if (!user || initialLoadDoneRef.current) return;
    initialLoadDoneRef.current = true;
    loadLiveData();
  }, [user?.uid, loadLiveData]);

  // "Opens the app again", the app itself coming back to the foreground,
  // not just switching back to this tab.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') loadLiveData();
    });
    return () => sub.remove();
  }, [loadLiveData]);

  const [pullRefreshing, setPullRefreshing] = useState(false);
  const handlePullRefresh = useCallback(async () => {
    Haptics.selectionAsync();
    setPullRefreshing(true);
    try {
      await loadLiveData();
    } finally {
      setPullRefreshing(false);
    }
  }, [loadLiveData]);


  useEffect(() => {
    const missing = myRatings.filter((r) => !r.content.runtimeMinutes && r.content.tmdbId);
    if (missing.length === 0) return;
    let cancelled = false;

    (async () => {
      const CONCURRENCY = 5;
      for (let i = 0; i < missing.length; i += CONCURRENCY) {
        if (cancelled) return;
        const slice = missing.slice(i, i + CONCURRENCY);
        const results = await Promise.all(
          slice.map((r) =>
            getRuntimeMinutes(r.content.tmdbId, r.content.mediaType)
              .then((mins) => ({ contentId: r.content.id, mins }))
              .catch(() => null)
          )
        );
        if (cancelled) return;
        const updates = results.filter((r) => r?.mins);
        if (updates.length === 0) continue;
        await Promise.all(
          updates.map(({ contentId, mins }) => updateContentRuntime(contentId, mins).catch(() => {}))
        );
        if (cancelled) return;
        setMyRatings((prev) =>
          prev.map((r) => {
            const found = updates.find((u) => u.contentId === r.content.id);
            return found ? { ...r, content: { ...r.content, runtimeMinutes: found.mins } } : r;
          })
        );
      }
    })();

    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myRatings.length]);

  // Display name / photo / bio are now edited from Settings > Account
  // Settings > Profile, refresh the locally-held auth snapshot whenever
  // this screen regains focus so edits made there show up here without
  // needing a full remount.
  useFocusEffect(
    useCallback(() => {
      setUser({ ...auth.currentUser });
    }, [])
  );

  // Every one of these is derived from the full myRatings array, for a
  // Living Archive-sized library (hundreds of ratings) recomputing all of
  // this via unmemoized sorts/reduces/filters on EVERY render (including
  // ones caused by completely unrelated state like `celebrating` or a tab
  // focus) was the actual source of Profile feeling laggy. One memo, keyed
  // on the array that actually changes.
  const stats = useMemo(() => {
    const ratedSorted = [...myRatings].sort((a, b) => b.rating.stars - a.rating.stars);
    // The "Your ratings" carousel itself wants most-recently-rated first
    // (not highest-rated first, which is what ratedSorted above is for,
    // still used below for the backdrop poster collage). createdAt can
    // come back as either a Firestore Timestamp or a raw {seconds} object
    // depending on where the rating was read from, same handling as the
    // Top 10 filter above.
    const toMs = (r) => {
      const c = r.rating?.createdAt;
      if (c?.toDate) return c.toDate().getTime();
      if (c?.seconds) return c.seconds * 1000;
      return 0;
    };
    const ratedByRecency = [...myRatings].sort((a, b) => toMs(b) - toMs(a));
    // Taste numbers (average, genres, decades, movie/show split) only look at
    // titles that are fully rated. A show with seasons still unrated is
    // left out of them, but its rated seasons still count toward hours.
    const finished = myRatings.filter((r) => isFullyRated(r.rating));
    const avgRating = finished.length
      ? (finished.reduce((sum, r) => sum + r.rating.stars, 0) / finished.length).toFixed(1)
      : '–';

    const genreCounts = {};
    finished.forEach((r) => {
      (r.content.genres || []).forEach((g) => {
        genreCounts[g] = (genreCounts[g] || 0) + 1;
      });
    });
    const topGenres = Object.entries(genreCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([g]) => g);

    const totalMinutes = myRatings.reduce((sum, r) => sum + countedRuntimeMinutes(r.rating, r.content.runtimeMinutes), 0);
    const totalHours = Math.floor(totalMinutes / 60);

    const movieCount = finished.filter((r) => r.content.mediaType !== 'tv').length;
    const tvCount = finished.filter((r) => r.content.mediaType === 'tv').length;

    const decadeCounts = {};
    finished.forEach((r) => {
      const y = r.content.year;
      if (y) {
        const decade = Math.floor(y / 10) * 10;
        decadeCounts[decade] = (decadeCounts[decade] || 0) + 1;
      }
    });
    const topDecadeEntry = Object.entries(decadeCounts).sort((a, b) => b[1] - a[1])[0];
    const topDecade = topDecadeEntry ? `${topDecadeEntry[0]}s` : null;

    const funFacts = [
      { icon: 'film-outline', text: `${movieCount} movies · ${tvCount} shows` },
      { icon: 'star-outline', text: `Avg rating ${avgRating}/10` },
      topDecade && { icon: 'calendar-outline', text: `Loves the ${topDecade}` },
    ].filter(Boolean);

    const backdropPosters = ratedSorted
      .filter((r) => r.content.thumbnailUrl)
      .slice(0, 3)
      .map((r) => r.content.thumbnailUrl);

    return { ratedByRecency, avgRating, topGenres, totalHours, movieCount, tvCount, funFacts, backdropPosters };
  }, [myRatings]);
  const { ratedByRecency, topGenres, totalHours, funFacts, backdropPosters } = stats;

  // Opens inside Profile's own stack (ContentDetail is registered there) so
  // the reverse morph can return to the exact card. `open` is the card-morph
  // launcher from the poster's MorphSource.
  const goToContent = useCallback((contentId, open) => goDetail(open, navigation, contentId),
  [navigation]);

  // Fixed-width horizontal cards, every item is exactly POSTER_WIDTH plus
  // one gap, so FlatList can place items without measuring each one first.
  // Matters most on low-end/small Android devices, where layout measurement
  // (not just JS work) is a real chunk of scroll jank on a horizontal list.
  const posterItemLayout = useCallback(
    (_, index) => ({
      length: POSTER_WIDTH + GRID_GAP,
      offset: (POSTER_WIDTH + GRID_GAP) * index,
      index,
    }),
    []
  );

  const completion = computeProfileCompletion({ hasPhoto: !!user?.photoURL, hasBio: !!bio || bioEverSet });

  return (
    <View className="flex-1" style={{ backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: SPACING.xl }}
        refreshControl={
          <RefreshControl refreshing={pullRefreshing} onRefresh={handlePullRefresh} tintColor={colors.primary} colors={[colors.primary]} />
        }
      >
        <View style={{ height: BACKDROP_HEIGHT, width: '100%' }}>
          {backdropPosters.length > 0 ? (
            <View className="flex-1 flex-row">
              {[0, 1, 2].map((i) => (
                <Image
                  key={i}
                  source={backdropPosters[i] ? { uri: backdropPosters[i] } : undefined}
                  className="flex-1 h-full"
                  style={!backdropPosters[i] ? { backgroundColor: colors.surface } : undefined}
                  blurRadius={2}
                />
              ))}
            </View>
          ) : (
            <View className="flex-1" style={{ backgroundColor: colors.surface }} />
          )}
          <LinearGradient
            colors={['transparent', `${colors.bg}8C`, colors.bg]}
            style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
          />
        </View>

        <View style={{ paddingHorizontal: 20, marginTop: -(AVATAR_SIZE / 2) }}>
          <View
            style={{
              flexDirection: 'row', alignItems: 'center', paddingBottom: 10,
            }}
          >
            <View style={[{ width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: AVATAR_SIZE / 2 }, shadow(colors, 'card')]}>
              {user?.photoURL ? (
                <Image
                  source={{ uri: user.photoURL }}
                  style={{ width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: AVATAR_SIZE / 2, borderWidth: 3, borderColor: colors.bg }}
                />
              ) : (
                <View
                  className="items-center justify-center"
                  style={{
                    width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: AVATAR_SIZE / 2,
                    backgroundColor: colors.primary, borderWidth: 3, borderColor: colors.bg,
                  }}
                >
                  <Text style={{ color: '#fff', fontSize: 34, fontFamily: 'Fredoka-SemiBold' }}>
                    {(user?.displayName || user?.email || '?')[0].toUpperCase()}
                  </Text>
                </View>
              )}
            </View>

            {/* Instagram-style stat row, number stacked over label,
                grounded by the thin baseline below rather than a filled
                card, evenly spaced beside the avatar rather than in a
                boxed strip underneath it. Badges intentionally isn't one
                of these, it already gets its own full screen (tap
                through from Settings/etc), so it doesn't need to compete
                for room in an already-tight 4-column row. */}
            <View style={{ flex: 1, flexDirection: 'row', justifyContent: 'space-between', marginLeft: 10, marginTop: AVATAR_SIZE * 0.28 }}>
              {ratingsLoaded ? (
                <StatNumber value={totalHours} formatValue={formatHours} label="hours watched" labelSize={10} />
              ) : <StatSkeleton />}
              {ratingsLoaded ? (
                <StatNumber value={myRatings.length} label="titles rated" labelSize={10} />
              ) : <StatSkeleton />}
              {followedCountLoaded ? (
                <StatNumber
                  value={followedCount}
                  label="following"
                  labelSize={10}
                  onPress={() => navigation.navigate('FollowedPeople')}
                />
              ) : <StatSkeleton />}
              {friendsLoaded ? (
                <StatNumber
                  value={friendCount}
                  label="friends"
                  labelSize={10}
                  onPress={() => navigation.navigate('Home', { screen: 'Friends' })}
                />
              ) : <StatSkeleton />}
            </View>
          </View>

          <View style={{ marginTop: 6 }}>
            <Text style={{ ...TYPOGRAPHY.title, color: colors.text }}>{user?.displayName || 'You'}</Text>

            {profileLoaded ? (
              !!bio && (
                <Text
                  style={{ ...TYPOGRAPHY.bodySmall, color: colors.text, marginTop: 6 }}
                  numberOfLines={3}
                >
                  {bio}
                </Text>
              )
            ) : <BioSkeleton />}
          </View>
        </View>

        <View className="px-5 mt-5">
          {profileLoaded && (
            <ProfileCompletionCard
              percent={completion.percent}
              remaining={completion.remaining}
              celebrating={celebrating}
              onCompleteNow={() => navigation.navigate('AccountSettings')}
              colors={colors}
            />
          )}
        </View>

        <View className="px-5 mt-2 mb-5">
          <BadgeShelf
            userId={user.uid}
            isSelf
            navigation={navigation}
            userName={user?.displayName || 'Someone'}
            onLoaded={setBadgeCount}
          />
        </View>

        {/* Wrapped is intentionally no longer opened from Profile, it now
            lives behind the notification bell, a push notification, or a
            Wrapped card shared in a Cinewood chat (see NotificationsScreen,
            notifications.js, and WrappedChatCard). Developer Tools still
            has a preview entry under Settings for testing. */}

        {!ratingsLoaded && (
          <View className="px-5">
            <TasteCardSkeleton colors={colors} />
          </View>
        )}
        {ratingsLoaded && (topGenres.length > 0 || funFacts.length > 0) && (
          <View className="px-5">
            <MotiView
              from={{ opacity: 0, translateY: 8 }}
              animate={{ opacity: 1, translateY: 0 }}
              transition={{ type: 'timing', duration: 300 }}
              className="rounded-2xl border p-4 mb-5"
              style={{ backgroundColor: colors.surface, borderColor: colors.border }}
            >
              <Text style={{ ...TYPOGRAPHY.title, color: colors.text, marginBottom: 10 }}>Your Taste</Text>
              {topGenres.length > 0 && (
                <View className="flex-row flex-wrap gap-1.5">
                  {topGenres.map((g) => (
                    <View
                      key={g}
                      className="px-2.5 py-1 rounded-full border"
                      style={{ backgroundColor: `${colors.primary}1A`, borderColor: colors.border }}
                    >
                      <Text style={{ ...TYPOGRAPHY.overline, color: colors.primary }}>{g}</Text>
                    </View>
                  ))}
                </View>
              )}
              {funFacts.length > 0 && (
                <View className="flex-row flex-wrap gap-1.5 mt-2.5">
                  {funFacts.map((f, i) => {
                    const FactIcon = ICON_MAP[f.icon] || Film;
                    return (
                      <View
                        key={i}
                        className="flex-row items-center gap-1.5 px-2.5 py-1.5 rounded-full border"
                        style={{ backgroundColor: colors.bg, borderColor: colors.border }}
                      >
                        <FactIcon size={13} color={colors.tertiary} />
                        <Text style={{ ...TYPOGRAPHY.overline, color: colors.text }}>{f.text}</Text>
                      </View>
                    );
                  })}
                </View>
              )}
            </MotiView>
          </View>
        )}

        {!ratingsLoaded && (
          <View className="px-5">
            <HistogramSkeleton colors={colors} />
          </View>
        )}
        {ratingsLoaded && myRatings.length > 0 && (
          <View className="px-5">
            <RatingHistogram items={myRatings} onSelectContent={(c) => goToContent(c.id)} />
          </View>
        )}

        {/* My Lists / My Duels, side by side, same row, instead of two
            full-width stacked banners: same destinations, half the
            vertical space. */}
        <View className="px-5 mb-5 flex-row" style={{ gap: SPACING.sm }}>
          <TouchableOpacity
            activeOpacity={0.75}
            onPress={() => { Haptics.selectionAsync(); navigation.navigate('MyLists'); }}
            className="flex-1 rounded-2xl border"
            style={{ backgroundColor: colors.surface, borderColor: colors.border, paddingVertical: 14, paddingHorizontal: SPACING.base }}
          >
            <View
              className="items-center justify-center rounded-full"
              style={{ width: 34, height: 34, backgroundColor: `${colors.primary}1F`, marginBottom: SPACING.sm }}
            >
              <ListMusic size={17} color={colors.primary} />
            </View>
            <View className="flex-row items-center justify-between">
              <Text style={{ ...TYPOGRAPHY.title, color: colors.text, flexShrink: 1 }} numberOfLines={1}>My Lists</Text>
              <ChevronRight size={16} color={colors.textSecondary} />
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.75}
            onPress={() => { Haptics.selectionAsync(); navigation.navigate('MyDuels'); }}
            className="flex-1 rounded-2xl border"
            style={{ backgroundColor: colors.surface, borderColor: colors.border, paddingVertical: 14, paddingHorizontal: SPACING.base }}
          >
            <View
              className="items-center justify-center rounded-full"
              style={{ width: 34, height: 34, backgroundColor: `${colors.lost}1F`, marginBottom: SPACING.sm }}
            >
              <Swords size={17} color={colors.lost} />
            </View>
            <View className="flex-row items-center justify-between">
              <Text style={{ ...TYPOGRAPHY.title, color: colors.text, flexShrink: 1 }} numberOfLines={1}>My Duels</Text>
              <ChevronRight size={16} color={colors.textSecondary} />
            </View>
          </TouchableOpacity>
        </View>

        {!watchlistLoaded && (
          <View className="mb-5 px-5">
            <SkeletonBlock width={140} height={20} radius={5} style={{ marginBottom: 10 }} />
            <PosterRowSkeleton posterWidth={POSTER_WIDTH} count={4} gap={GRID_GAP} />
          </View>
        )}
        {watchlistLoaded && watchlist.length > 0 && (
          <View className="mb-5 px-5">
            <View className="flex-row items-center justify-between mb-2.5">
              <Text style={{ ...TYPOGRAPHY.title, color: colors.text }}>Watchlist ({watchlist.length})</Text>
              {watchlist.length > PREVIEW_COUNT && (
                <TouchableOpacity onPress={() => navigation.navigate('Home', { screen: 'WatchlistGrid', params: { userId: user.uid } })}>
                  <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.primary }}>See all</Text>
                </TouchableOpacity>
              )}
            </View>
            <FlatList
              data={watchlist.slice(0, PREVIEW_COUNT)}
              horizontal
              {...tabSwipeGuardProps}
              showsHorizontalScrollIndicator={false}
              keyExtractor={(item) => item.contentId}
              contentContainerStyle={{ gap: GRID_GAP }}
              getItemLayout={posterItemLayout}
              renderItem={({ item }) => (
                <MorphSource
                  style={{ width: POSTER_WIDTH }}
                  box={{ x: 0, y: 0, w: POSTER_WIDTH, h: POSTER_WIDTH * 1.5 }}
                  radius={12}
                  poster={item.thumbnailUrl}
                  nativeImage
                >
                {(open) => (
                <TouchableOpacity
                  style={{ width: POSTER_WIDTH }}
                  activeOpacity={0.85}
                  onPress={() => goToContent(item.contentId, open)}
                >
                  {item.thumbnailUrl ? (
                    <Image
                      source={{ uri: item.thumbnailUrl }}
                      style={{ width: POSTER_WIDTH, height: POSTER_WIDTH * 1.5, borderRadius: 12, backgroundColor: colors.surface }}
                    />
                  ) : (
                    <View
                      className="items-center justify-center"
                      style={{ width: POSTER_WIDTH, height: POSTER_WIDTH * 1.5, borderRadius: 12, backgroundColor: colors.surface }}
                    >
                      <Film size={22} color={colors.textSecondary} />
                    </View>
                  )}
                  <Text style={{ ...TYPOGRAPHY.overline, color: colors.text, marginTop: SPACING.xs }} numberOfLines={1}>{item.contentName}</Text>
                </TouchableOpacity>
                )}
                </MorphSource>
              )}
            />
          </View>
        )}

        <View className="px-5">
          <View className="flex-row items-center justify-between mb-2.5">
            <Text style={{ ...TYPOGRAPHY.title, color: colors.text }}>Your ratings</Text>
            {ratedByRecency.length > PREVIEW_COUNT && (
              <TouchableOpacity onPress={() => navigation.navigate('Home', { screen: 'RatingsGrid', params: { userId: user.uid } })}>
                <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.primary }}>See all</Text>
              </TouchableOpacity>
            )}
          </View>
          {!ratingsLoaded ? (
            <PosterRowSkeleton posterWidth={POSTER_WIDTH} count={5} gap={GRID_GAP} />
          ) : ratedByRecency.length > 0 ? (
            <FlatList
              data={ratedByRecency.slice(0, PREVIEW_COUNT)}
              horizontal
              {...tabSwipeGuardProps}
              showsHorizontalScrollIndicator={false}
              keyExtractor={(item) => item.content.id}
              contentContainerStyle={{ gap: GRID_GAP }}
              getItemLayout={posterItemLayout}
              renderItem={({ item }) => (
                <MorphSource
                  style={{ width: POSTER_WIDTH }}
                  box={{ x: 0, y: 0, w: POSTER_WIDTH, h: POSTER_WIDTH * 1.5 }}
                  radius={12}
                  poster={item.content.thumbnailUrl}
                  nativeImage
                  decor={(
                    <View style={{ position: 'absolute', top: 4, right: 4 }}>
                      <RatingBadge rating={item.rating.stars} size="sm" />
                    </View>
                  )}
                >
                {(open) => (
                <TouchableOpacity
                  style={{ width: POSTER_WIDTH }}
                  activeOpacity={0.85}
                  onPress={() => goToContent(item.content.id, open)}
                >
                  {item.content.thumbnailUrl ? (
                    <Image
                      source={{ uri: item.content.thumbnailUrl }}
                      style={{ width: POSTER_WIDTH, height: POSTER_WIDTH * 1.5, borderRadius: 12, backgroundColor: colors.surface }}
                    />
                  ) : (
                    <View
                      className="items-center justify-center"
                      style={{ width: POSTER_WIDTH, height: POSTER_WIDTH * 1.5, borderRadius: 12, backgroundColor: colors.surface }}
                    >
                      <Film size={22} color={colors.textSecondary} />
                    </View>
                  )}
                  <View className="absolute top-1 right-1">
                    <RatingBadge rating={item.rating.stars} size="sm" />
                  </View>
                  <Text style={{ ...TYPOGRAPHY.overline, color: colors.text, marginTop: SPACING.xs }} numberOfLines={1}>{item.content.name}</Text>
                </TouchableOpacity>
                )}
                </MorphSource>
              )}
            />
          ) : (
            <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, paddingTop: SPACING.sm }}>
              You haven't rated anything yet.
            </Text>
          )}
        </View>
      </ScrollView>

      <ShareCardModal
        visible={shareCardVisible}
        onClose={() => setShareCardVisible(false)}
        variant="topTen"
        items={topTenThisYear}
        year={currentYear}
        userName={user?.displayName || 'Someone'}
      />

      <InviteFriendsModal
        visible={inviteVisible}
        onClose={() => setInviteVisible(false)}
        username={username}
        name={user?.displayName}
      />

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
    </View>
  );
}

const styles = StyleSheet.create({
  wrappedCard: { borderRadius: RADIUS.card, borderWidth: 1, overflow: 'hidden' },
  wrappedGradient: { flexDirection: 'row', alignItems: 'center', paddingVertical: SPACING.base, paddingHorizontal: 18 },
});
