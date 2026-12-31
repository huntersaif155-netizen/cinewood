import Section from '../components/ui/Section';
import ListRow from '../components/ui/ListRow';
import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity,
  RefreshControl, Animated,
} from 'react-native';
import { Search, Users, Bell } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import { useThemeColors } from '../theme/palette';
import { SPACING, LAYOUT, DURATION, EASE, shadow, PRESS_SCALE, TYPOGRAPHY } from '../theme/tokens';
import {
  listenToUnreadInboxCount, getIncomingFriendRequests, getFriends, getPresenceForUsers,
  getFriendsReviewsFeed,
} from '../services/db';
import { getQuickLevelInfo } from '../services/badges';
import { getHeroPickForUser } from '../services/recommendations';
import { SearchMorphSource } from '../components/SearchMorph';
import { auth } from '../services/firebase';
import HeroPick from '../components/HeroPick';
import { useFrostlight, useFestivePalette, FestiveBackdrop, ForegroundSnow, Frosted, IcyTouch, Garland, Flourish } from '../components/Frostlight';
import { HeroPickSkeleton, HomeProgressCardSkeleton } from '../components/HomeSkeletons';
import LeaderboardTeaser from '../components/LeaderboardTeaser';
import DuelsTeaser from '../components/DuelsTeaser';
import FriendsPresenceList from '../components/FriendsPresenceList';
import HomeProgressCard from '../components/HomeProgressCard';
import FriendsDropdown from '../components/FriendsDropdown';
import FriendReviewsFeed from '../components/FriendReviewsFeed';
import IconButton from '../components/IconButton';
import WelcomeProfilePopup from '../components/WelcomeProfilePopup';
// REMOVED: ProjectorLoader (the cinematic projector-beam/film-grain/dust-
// particle intro) used to wrap this screen on first launch. It forced a
// fixed minimum ~2+ seconds of animation (warmup + sweep + welcome-title
// reveal/hold/fade, see its own MIN_INTRO_MS/WARMUP_MS/SWEEP_MS constants)
// before the real Home screen became interactive, regardless of how fast
// data actually loaded, removed for launch speed, per request. Home now
// renders immediately; a plain ActivityIndicator covers the brief real
// loading window instead (see `dataReady` below).

export const HOME_CACHE_KEY = (uid) => `home_snapshot_${uid || 'guest'}`;

// Read-modify-write so friends/heroPick/badgeData (each written from its
// own independent, parallel fetch, see load() below) never clobber one
// another by each calling setItem with only their own field.
async function mergeHomeCache(uid, patch) {
  if (!uid) return;
  try {
    const raw = await AsyncStorage.getItem(HOME_CACHE_KEY(uid));
    const current = raw ? JSON.parse(raw) : {};
    await AsyncStorage.setItem(HOME_CACHE_KEY(uid), JSON.stringify({ ...current, ...patch }));
  } catch {
    // best-effort cache, a failed write just means next cold launch
    // falls back to the normal skeleton-then-live-fetch path
  }
}

// Module-scope, not component state: the cinematic intro should only play
// once per cold start (first Home mount), not every time the user
// pull-to-refreshes or re-focuses the tab. Resets naturally on app reload.


export default function HomeScreen({ navigation }) {
  const colors = useThemeColors();
  const [friends, setFriends] = useState([]);
  const [presenceByUser, setPresenceByUser] = useState({});
  const [badgeData, setBadgeData] = useState(null);
  const [badgeLoading, setBadgeLoading] = useState(true);
  const frost = useFrostlight();
  const festivePalette = useFestivePalette();
  const [heroPick, setHeroPick] = useState(null);
  const [heroPickLoading, setHeroPickLoading] = useState(true);
  const [unreadCount, setUnreadCount] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [friendRequestCount, setFriendRequestCount] = useState(0);
  const [friendsDropdownVisible, setFriendsDropdownVisible] = useState(false);
  const [friendReviews, setFriendReviews] = useState([]);
  const [friendReviewsLoading, setFriendReviewsLoading] = useState(true);
  const [friendReviewsError, setFriendReviewsError] = useState(null);

  const headerAnim = useRef(new Animated.Value(0)).current;
  const searchScale = useRef(new Animated.Value(1)).current;
  const liveLoadedRef = useRef(false);

  useEffect(() => {
    const user = auth.currentUser;
    if (!user) return;
    const unsub = listenToUnreadInboxCount(user.uid, setUnreadCount);
    return unsub;
  }, []);

  useEffect(() => {
    const uid = auth.currentUser?.uid;
    AsyncStorage.getItem(HOME_CACHE_KEY(uid)).then((raw) => {
      if (!raw || liveLoadedRef.current) return;
      try {
        const cached = JSON.parse(raw);
        setFriends(cached.friends || []);
        // Same idea as friends above, extended to the hero pick and XP
        // card, these are what the "Home skeleton" actually is
        // (HeroPickSkeleton / HomeProgressCardSkeleton below), and they
        // used to always show on every cold launch even though the same
        // hero pick and level/XP were already on screen moments ago last
        // session. Paint instantly from what we last knew, then let the
        // live fetches below correct anything that's actually changed,
        // same cache-then-reconcile shape as the fast-open path in
        // RootNavigator.js.
        if (cached.heroPick !== undefined) {
          setHeroPick(cached.heroPick);
          setHeroPickLoading(false);
        }
        if (cached.badgeData !== undefined) {
          setBadgeData(cached.badgeData);
          setBadgeLoading(false);
        }
      } catch {
        // corrupt cache, ignore, live fetch will populate normally
      }
    });
  }, []);

  const load = useCallback(async () => {
    const user = auth.currentUser;
    Animated.timing(headerAnim, { toValue: 1, duration: DURATION.modal, easing: EASE.standard, useNativeDriver: true }).start();
    if (!user) return;

    getIncomingFriendRequests(user.uid).then((reqs) => setFriendRequestCount(reqs.length)).catch(() => {});
    // getQuickLevelInfo instead of the full badge-shelf fetch, Home's
    // card only needs level/XP/badge-count, not every badge's individual
    // progress, so there's no reason to pay for the full evaluation just
    // to paint this card. See services/badges.js for the full trade-off.
    // On failure, keep whatever level/XP was last shown rather than
    // blanking it to null, a transient fetch error shouldn't read as
    // "you lost your progress," it should just quietly retry next focus.
    getQuickLevelInfo(user.uid)
      .then((data) => { setBadgeData(data); mergeHomeCache(user.uid, { badgeData: data }); })
      .catch(() => {})
      .finally(() => setBadgeLoading(false));
    getHeroPickForUser(user.uid)
      .then((pick) => { setHeroPick(pick); mergeHomeCache(user.uid, { heroPick: pick }); })
      .catch(() => setHeroPick(null))
      .finally(() => setHeroPickLoading(false));

    try {
      const f = await getFriends(user.uid);
      setFriends(f);
      liveLoadedRef.current = true;
      mergeHomeCache(user.uid, { friends: f });
      if (f.length) {
        getPresenceForUsers(f.map((fr) => fr.id)).then(setPresenceByUser).catch(() => setPresenceByUser({}));
        setFriendReviewsError(null);
        getFriendsReviewsFeed(user.uid, f.map((fr) => fr.id))
          .then((rows) => { setFriendReviews(rows); setFriendReviewsError(null); })
          .catch((err) => setFriendReviewsError(err.message || "Couldn't load reviews"))
          .finally(() => setFriendReviewsLoading(false));
      } else {
        setPresenceByUser({});
        setFriendReviews([]);
        setFriendReviewsLoading(false);
      }
    } catch {
      setFriends([]);
      setFriendReviews([]);
      setFriendReviewsLoading(false);
    }
  }, [headerAnim]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const bellScale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (unreadCount > 0) {
      Animated.sequence([
        Animated.spring(bellScale, { toValue: 1.3, useNativeDriver: true, speed: 60 }),
        Animated.spring(bellScale, { toValue: 1, useNativeDriver: true, speed: 30 }),
      ]).start();
    }
  }, [unreadCount]);

  useEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm }}>
          <IconButton
            icon={Users}
            size={19}
            buttonSize={38}
            badge={friendRequestCount}
            active={friendRequestCount > 0}
            onPress={() => setFriendsDropdownVisible(true)}
          />
          <Animated.View style={{ transform: [{ scale: bellScale }] }}>
            <IconButton
              icon={Bell}
              size={19}
              buttonSize={38}
              badge={unreadCount}
              active={unreadCount > 0}
              onPress={() => navigation.navigate('Notifications')}
            />
          </Animated.View>
        </View>
      ),
    });
  }, [navigation, unreadCount, friendRequestCount, bellScale]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const searchPressIn = () => Animated.timing(searchScale, { toValue: PRESS_SCALE, duration: DURATION.press, easing: EASE.standard, useNativeDriver: true }).start();
  const searchPressOut = () => Animated.timing(searchScale, { toValue: 1, duration: DURATION.press, easing: EASE.standard, useNativeDriver: true }).start();

  const goToFriendProfile = useCallback((friend) => {
    navigation.navigate('PublicProfile', { userId: friend.uid || friend.id, userName: friend.name });
  }, [navigation]);

  // `open` is the card-morph launcher from HeroPick's MorphSource, when
  // present, the card grows into the detail skeleton and the push below runs
  // once it's covering the screen (see components/CardMorph.js).
  const goToHeroPick = useCallback((item, open) => {
    const go = () => navigation.navigate('ContentDetail', { contentId: item.id, morph: !!open });
    if (open) open(() => go);
    else go();
  }, [navigation]);

  const retryFriendReviews = useCallback(() => {
    const user = auth.currentUser;
    if (!user || !friends.length) return;
    setFriendReviewsError(null);
    getFriendsReviewsFeed(user.uid, friends.map((fr) => fr.id))
      .then((rows) => { setFriendReviews(rows); setFriendReviewsError(null); })
      .catch((err) => setFriendReviewsError(err.message || "Couldn't load reviews"));
  }, [friends]);

  // Everything the projector loader is "waiting on", once all three have
  // settled (success or failure; each already resolves its own loading
  // flag in a .catch/.finally above) the loader is free to show the
  // welcome title and reveal the real screen.
  // Each section below (hero pick, badges, friend reviews) already renders
  // its own skeleton off its own *Loading flag the moment it mounts, that
  // per-section loading state is the "simple loading" now, in place of the
  // removed cinematic intro.
  return (
      <View className="flex-1" style={{ backgroundColor: colors.bg }}>
        {frost ? <FestiveBackdrop /> : null}
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: LAYOUT.gutter, paddingTop: frost ? 0 : SPACING.base, paddingBottom: SPACING.lg, flexGrow: 1 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        >
          <Animated.View style={{ opacity: headerAnim, flex: 1 }}>
            {frost ? <Garland inset={LAYOUT.gutter} /> : null}
            <SearchMorphSource placeholder="Search movies & shows…">
              {(open) => (
                <Animated.View style={{ transform: [{ scale: searchScale }] }}>
                  <IcyTouch radius={999}>
                  <TouchableOpacity
                    className="flex-row items-center gap-2.5 rounded-full px-4"
                    style={{ backgroundColor: colors.surface, minHeight: LAYOUT.touch + 4, borderWidth: 1, borderColor: frost ? festivePalette.gold + '55' : 'transparent' }}
                    activeOpacity={1}
                    onPressIn={searchPressIn}
                    onPressOut={searchPressOut}
                    onPress={() => { Haptics.selectionAsync(); open(() => navigation.navigate('TMDbSearch')); }}
                  >
                    <Search size={18} color={colors.textSecondary} />
                    <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.bodySmall }}>Search movies & shows…</Text>
                    <Frosted radius={26} depth={6} seed={4} />
                  </TouchableOpacity>
                  </IcyTouch>
                </Animated.View>
              )}
            </SearchMorphSource>

            {/* Buttercup's daily pick, the one thing on Home that isn't a
                shelf, same as it always was, now sitting above the
                analytics row instead of a whole feed of carousels below it.
                Always reserves HeroPickSkeleton's height while loading, so
                Leaderboard/Friends below never have to jump down once the
                real pick arrives. */}
            <View style={{ marginTop: SPACING.base }}>
              {heroPickLoading ? (
                <HeroPickSkeleton />
              ) : heroPick?.item ? (
                <IcyTouch radius={28}><HeroPick pick={heroPick} onSelect={goToHeroPick} festive={frost} /></IcyTouch>
              ) : null}
            </View>

            {frost ? <Flourish style={{ marginTop: SPACING.lg }} /> : null}

            <Section title="Your circle" grouped style={{ paddingHorizontal: 0, marginTop: frost ? SPACING.base : SPACING.lg }}>
              <LeaderboardTeaser onPress={() => navigation.navigate('Leaderboard')} />
              <DuelsTeaser onPress={() => navigation.navigate('Arena')} />
            </Section>

            <View style={{ marginTop: SPACING.md }}>
              {friends.length > 0 ? (
                <View>
                <FriendsPresenceList
                  friends={friends}
                  presenceByUser={presenceByUser}
                  onSelectFriend={goToFriendProfile}
                  onPress={() => navigation.navigate('Friends')}
                  title="Friends"
                  limit={3}
                />
                <Frosted seed={11} />
                </View>
              ) : (
                <Section grouped style={{ paddingHorizontal: 0, marginTop: 0 }}>
                  <ListRow
                    Icon={Users}
                    label="Friends"
                    subtitle="Add friends to see who's active."
                    onPress={() => { Haptics.selectionAsync(); navigation.navigate('Friends'); }}
                    last
                  />
                </Section>
              )}
            </View>

            <View style={{ marginTop: SPACING.md, marginBottom: SPACING.lg }}>
              {badgeLoading ? (
                <HomeProgressCardSkeleton />
              ) : (
                <View>
                <HomeProgressCard
                  levelInfo={badgeData?.levelInfo}
                  unlockedCount={badgeData?.unlockedCount}
                  totalCount={badgeData?.totalCount}
                  onPress={() => navigation.navigate('Badges')}
                />
                <Frosted seed={17} />
                </View>
              )}
            </View>

            <FriendReviewsFeed
              reviews={friendReviews}
              loading={friendReviewsLoading}
              error={friendReviewsError}
              onRetry={retryFriendReviews}
              onReviewsChange={setFriendReviews}
              friends={friends}
              navigation={navigation}
            />

          </Animated.View>
        </ScrollView>
        {frost ? <ForegroundSnow /> : null}

        <FriendsDropdown
          visible={friendsDropdownVisible}
          onClose={() => setFriendsDropdownVisible(false)}
          user={auth.currentUser}
          navigation={navigation}
          onRequestsChanged={(updater) => setFriendRequestCount(updater)}
        />

        <WelcomeProfilePopup navigation={navigation} />
      </View>
  );
}
