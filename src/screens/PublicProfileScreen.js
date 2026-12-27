import { tabSwipeGuardProps } from '../services/tabSwipeLock';
import React, { useCallback, useState, useEffect, useRef } from 'react';
import {
  View, Text, ScrollView, FlatList, TouchableOpacity, StyleSheet,
  Image, Alert, ActivityIndicator, Dimensions,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { Film, UserPlus, MessageCircle, CloudOff, Lock, ListMusic, Swords, ChevronRight } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useFocusEffect } from '@react-navigation/native';
import { auth } from '../services/firebase';
import {
  getUserRatings,
  getUserProfile,
  getWatchlist,
  getFriendshipStatus,
  sendFriendRequest,
  getIncomingFriendRequests,
  respondToFriendRequest,
  createOrGetDirectChat,
  getUserPublicLists,
} from '../services/db';
import { listDuels } from '../services/duelsApi';
import { getPrivacySettings, canView } from '../services/privacy';
import { useThemeColors } from '../theme/palette';
import { shadow, TYPOGRAPHY, SPACING } from '../theme/tokens';
import RatingBadge from '../components/RatingBadge';
import RatingHistogram from '../components/RatingHistogram';
import StatNumber from '../components/StatNumber';
import CompatibilityCard from '../components/CompatibilityCard';
import BadgeShelf from '../components/BadgeShelf';
import DuelCard from '../components/DuelCard';
import { getTasteCompatibility } from '../services/compatibility';
import { StatSkeleton, HistogramSkeleton, PosterRowSkeleton } from '../components/ProfileSkeletons';
import { SkeletonBlock } from '../components/Skeleton';
import { MorphSource, goDetail } from '../components/CardMorph';
import { isFullyRated, countedRuntimeMinutes } from '../services/seasonRatings';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const GRID_GAP = 10;
const GRID_COLUMNS = 3;
const POSTER_WIDTH = (SCREEN_WIDTH - 24 * 2 - GRID_GAP * (GRID_COLUMNS - 1)) / GRID_COLUMNS;
const AVATAR_SIZE = 92;
const BACKDROP_HEIGHT = 150;
const PREVIEW_COUNT = 10;
const PUBLIC_PROFILE_CACHE_KEY = (uid) => `public_profile_snapshot_${uid}`;

// Consistent, actually-legible treatment for "this person has hidden X",
// replaces bare gray one-line text with a small card, an icon, and enough
// contrast to read as an intentional state rather than a rendering glitch.
function PrivacyHiddenNote({ text, colors, style }) {
  return (
    <View style={[{
      flexDirection: 'row', alignItems: 'center', gap: 10,
      backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
      borderRadius: 14, paddingVertical: 12, paddingHorizontal: 14, marginTop: 8,
    }, style]}>
      <View style={{
        width: 30, height: 30, borderRadius: 15, backgroundColor: `${colors.textSecondary}22`,
        alignItems: 'center', justifyContent: 'center',
      }}>
        <Lock size={14} color={colors.textSecondary} />
      </View>
      <Text style={{ flex: 1, ...TYPOGRAPHY.caption, color: colors.textSecondary, lineHeight: 18 }}>
        {text}
      </Text>
    </View>
  );
}

// Full-page placeholder shown while `loading` and/or (for someone else's
// profile) `privacyLoaded` are still in flight, stands in the exact shape
// of the real layout below, top to bottom, instead of a bare spinner that
// pops straight to a fully-formed page. Nothing here is privacy-gated
// (it's just generic shapes), so unlike the real sections it's always
// safe to render immediately, before we even know what this person has
// chosen to hide.
function PublicProfileSkeleton({ colors }) {
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={[styles.backdropWrap, { backgroundColor: colors.surface }]} />
      <View style={styles.header}>
        <SkeletonBlock width={AVATAR_SIZE} height={AVATAR_SIZE} radius={AVATAR_SIZE / 2} style={{ marginBottom: 10 }} />
        <SkeletonBlock width={140} height={20} radius={6} style={{ marginBottom: 16 }} />
        <View style={[styles.heroRow, { backgroundColor: colors.surface, borderColor: colors.surface, justifyContent: 'space-around' }]}>
          <StatSkeleton /><StatSkeleton /><StatSkeleton />
        </View>
      </View>
      <View style={{ paddingHorizontal: 24, marginTop: 20 }}>
        <HistogramSkeleton colors={colors} />
        <SkeletonBlock width={100} height={16} radius={5} style={{ marginBottom: 10 }} />
        <PosterRowSkeleton posterWidth={POSTER_WIDTH} count={4} gap={GRID_GAP} />
        <SkeletonBlock width={100} height={16} radius={5} style={{ marginTop: 20, marginBottom: 10 }} />
        <PosterRowSkeleton posterWidth={POSTER_WIDTH} count={4} gap={GRID_GAP} />
      </View>
    </View>
  );
}

// Stands in for the compatibility card specifically, this fetch is
// separate from (and often slower than) the rest of the profile, so
// without its own placeholder it used to just pop into existence whenever
// it finished, well after everything else had already settled.
function CompatibilityCardSkeleton({ colors }) {
  return (
    <View style={{
      borderRadius: 18, borderWidth: 1, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14,
      backgroundColor: colors.surface, borderColor: colors.surface,
    }}>
      <SkeletonBlock width={46} height={46} radius={23} />
      <View style={{ flex: 1, gap: 6 }}>
        <SkeletonBlock width={120} height={13} radius={4} />
        <SkeletonBlock width={180} height={11} radius={4} />
      </View>
    </View>
  );
}

// Shows ANY user's profile, your own (read-only summary, with a link back
// to the editable Profile tab) or a friend/stranger's (with Friend + Message
// actions). Laid out to match the Profile tab exactly: hero stats, rating
// distribution, watchlist preview, then recent ratings preview, instead of
// the old condensed avg-rating/top-genre card.
export default function PublicProfileScreen({ navigation, route }) {
  const colors = useThemeColors();
  const currentUser = auth.currentUser;
  const targetId = route?.params?.userId || currentUser?.uid;
  const isSelf = targetId === currentUser?.uid;

  const [profile, setProfile] = useState(null);
  const [ratings, setRatings] = useState([]);
  const [friendCount, setFriendCount] = useState(0);
  const [watchlist, setWatchlist] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [friendStatus, setFriendStatus] = useState('none');
  const [incomingRequest, setIncomingRequest] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [messaging, setMessaging] = useState(false);
  const [compatibility, setCompatibility] = useState(null);
  // Separate from the main `loading` flag, taste compatibility is its own,
  // often-slower fetch (see load() below), so this is what lets the card's
  // slot show a skeleton of its own instead of just popping in once ready.
  const [compatibilityLoading, setCompatibilityLoading] = useState(false);
  const [publicDuels, setPublicDuels] = useState([]);
  const [publicDuelsLoading, setPublicDuelsLoading] = useState(false);
  const [publicLists, setPublicLists] = useState([]);
  const [publicListsLoading, setPublicListsLoading] = useState(false);
  const [targetPrivacy, setTargetPrivacy] = useState(null);
  // Was: sections rendered as visible-by-default (canView() treats an
  // unloaded privacy map as "everyone") the instant cached/live data
  // arrived, then popped to hidden a beat later once getPrivacySettings
  // actually resolved, so a fully private account's data flashed on
  // screen before locking. Nothing privacy-gated renders until this is
  // true; see the spinner branch below.
  const [privacyLoaded, setPrivacyLoaded] = useState(false);

  // This screen is pushed fresh onto the stack every time you open someone's
  // profile (unlike the Profile tab, which stays mounted), so without a
  // cache, you'd see the full loading spinner on every single visit, even to
  // a profile you looked at 10 seconds ago. Same guard-against-stale-cache
  // pattern as the Profile tab: a slow cache read can never clobber live data.
  const liveLoadedRef = useRef(false);
  // Bumped at the start of every load() call. A call only commits its
  // results if it's still the most recent one by the time it resolves,
  // otherwise an older, slower fetch (e.g. from a rapid refocus) can land
  // after a newer one and stomp good data with stale/rejected fallbacks,
  // which is what was making the stat box flicker or momentarily blank.
  const loadIdRef = useRef(0);

  useEffect(() => {
    liveLoadedRef.current = false;
    setCompatibility(null);
    setCompatibilityLoading(false);
    setPublicDuels([]);
    setPublicLists([]);
    setTargetPrivacy(null);
    setPrivacyLoaded(false);
    AsyncStorage.getItem(PUBLIC_PROFILE_CACHE_KEY(targetId)).then((raw) => {
      if (!raw || liveLoadedRef.current) return;
      try {
        const cached = JSON.parse(raw);
        setProfile(cached.profile || null);
        setRatings(cached.ratings || []);
        setFriendCount(cached.friendCount ?? 0);
        setWatchlist(cached.watchlist || []);
        setLoading(false); // we have something real to show, skip the spinner
      } catch {
        // corrupt cache, ignore, live fetch below will populate normally
      }
    });
  }, [targetId]);

  const load = useCallback(async () => {
    const thisLoad = ++loadIdRef.current;
    setLoadError(null);
    try {
      // getUserProfile / getUserRatings are public data, safe for anyone.
      // getWatchlist is a private-to-owner subcollection in your Firestore
      // rules, so reading someone ELSE's will legitimately be denied.
      // friendCount is NOT read from the private `friends` subcollection
      // (that's owner-only and would always fail for a viewer), it's a
      // denormalized field on the profile doc itself, kept in sync by
      // respondToFriendRequest/removeFriend, so it's always readable.
      // Fetching independently (instead of Promise.all) means a permission
      // error on one doesn't take the whole profile down with it.
      const [profileResult, ratingsResult, watchlistResult] = await Promise.allSettled([
        getUserProfile(targetId),
        getUserRatings(targetId, { viewerId: auth.currentUser?.uid }),
        getWatchlist(targetId),
      ]);

      if (profileResult.status === 'rejected') throw profileResult.reason;
      const nextProfile = profileResult.value;
      const nextRatings = ratingsResult.status === 'fulfilled' ? ratingsResult.value : [];
      const nextFriendCount = nextProfile?.friendCount ?? 0;
      const nextWatchlist = watchlistResult.status === 'fulfilled' ? watchlistResult.value : [];

      // An older, slower load() can resolve after a newer one, if so, its
      // results are stale, so don't let it clobber what's already on screen.
      if (thisLoad !== loadIdRef.current) return;

      liveLoadedRef.current = true;
      setProfile(nextProfile);
      setRatings(nextRatings);
      setFriendCount(nextFriendCount);
      setWatchlist(nextWatchlist);
      if (ratingsResult.status === 'rejected') {
        console.warn('Could not read ratings for', targetId, ratingsResult.reason?.message);
      }
      if (watchlistResult.status === 'rejected') {
        console.warn('Could not read watchlist for', targetId, watchlistResult.reason?.message);
      }
      // Profile + ratings + friendCount are always public, so they're always
      // safe to cache. Watchlist is only included when it actually loaded
      // (owner viewing their own, or a future "friends can see" rule),
      // otherwise we keep whatever watchlist was cached before rather than
      // overwriting a good snapshot with a permission-denied empty one.
      // Ratings gets the same protection now, a rejected fetch (e.g. a
      // transient index/permission hiccup) used to cache an empty array
      // unconditionally, which then kept showing "hasn't rated anything
      // yet" on every subsequent visit even after the real problem was
      // fixed, since the stale empty cache painted first on every load.
      AsyncStorage.getItem(PUBLIC_PROFILE_CACHE_KEY(targetId)).then((raw) => {
        let watchlistToCache = nextWatchlist;
        let ratingsToCache = nextRatings;
        let previous = null;
        if (watchlistResult.status !== 'fulfilled' || ratingsResult.status !== 'fulfilled') {
          try {
            previous = raw ? JSON.parse(raw) : null;
          } catch {
            previous = null;
          }
        }
        if (watchlistResult.status !== 'fulfilled') {
          watchlistToCache = previous?.watchlist || [];
        }
        if (ratingsResult.status !== 'fulfilled') {
          ratingsToCache = previous?.ratings || [];
        }
        AsyncStorage.setItem(
          PUBLIC_PROFILE_CACHE_KEY(targetId),
          JSON.stringify({ profile: nextProfile, ratings: ratingsToCache, friendCount: nextFriendCount, watchlist: watchlistToCache })
        ).catch(() => {});
      }).catch(() => {});

      if (!isSelf && currentUser) {
        // Non-fatal: a hiccup on the friendship lookup shouldn't take down
        // a profile that otherwise loaded fine, default to 'none'.
        let status = 'none';
        try {
          status = await getFriendshipStatus(currentUser.uid, targetId);
        } catch (err) {
          console.warn('Could not load friendship status:', err.message);
        }
        if (thisLoad !== loadIdRef.current) return;
        setFriendStatus(status);
        if (status === 'incoming') {
          try {
            const incoming = await getIncomingFriendRequests(currentUser.uid);
            if (thisLoad !== loadIdRef.current) return;
            setIncomingRequest(incoming.find((r) => r.fromUid === targetId) || null);
          } catch (err) {
            console.warn('Could not load incoming request:', err.message);
          }
        }

        // Privacy rules are the target's own choice, not ours, fetched
        // separately so a slow/failed read never blocks the rest of the
        // profile (defaults to "everyone" if it can't load, matching the
        // pre-privacy behavior rather than locking someone out by accident).
        getPrivacySettings(targetId)
          .then((p) => { if (thisLoad === loadIdRef.current) { setTargetPrivacy(p); setPrivacyLoaded(true); } })
          .catch((err) => {
            console.warn('Could not load privacy settings:', err.message);
            if (thisLoad === loadIdRef.current) setPrivacyLoaded(true);
          });

        // Taste compatibility is its own fetch (separate collections/reads)
        // so a slow or failed comparison never blocks the rest of the
        // profile from rendering. { full: false } keeps this to the compact
        // card's needs only (no whole-catalog scan for recommendations),
        // and passing nextRatings skips re-querying targetId's ratings,
        // they were already fetched above for the ratings preview strip.
        setCompatibilityLoading(true);
        getTasteCompatibility(currentUser.uid, targetId, { full: false, ratingsB: nextRatings })
          .then((result) => { if (thisLoad === loadIdRef.current) setCompatibility(result); })
          .catch((err) => console.warn('Could not load taste compatibility:', err.message))
          .finally(() => { if (thisLoad === loadIdRef.current) setCompatibilityLoading(false); });

        // Duels and Lists previews, both queries are inherently
        // public-only already (listDuels only ever returns duels with
        // public: true; getUserPublicLists explicitly filters isPublic ==
        // true, matching the Firestore rule), so there's no separate
        // privacy flag to check here: an empty result IS "nothing public
        // to show," not "hidden."
        setPublicDuelsLoading(true);
        listDuels({ contestantUid: targetId, sort: 'recent', limit: 10 })
          .then((list) => { if (thisLoad === loadIdRef.current) setPublicDuels(list); })
          .catch(() => {})
          .finally(() => { if (thisLoad === loadIdRef.current) setPublicDuelsLoading(false); });

        setPublicListsLoading(true);
        getUserPublicLists(targetId)
          .then((list) => { if (thisLoad === loadIdRef.current) setPublicLists(list); })
          .catch(() => {})
          .finally(() => { if (thisLoad === loadIdRef.current) setPublicListsLoading(false); });
      }
    } catch (err) {
      if (thisLoad !== loadIdRef.current) return;
      // Only the profile doc itself and (if not self) the friendship-status
      // lookup are treated as fatal, those are the pieces the screen can't
      // render anything sensible without.
      console.error('Failed to load profile:', err);
      setLoadError(err.message || 'Something went wrong.');
    } finally {
      if (thisLoad === loadIdRef.current) setLoading(false);
    }
  }, [targetId, isSelf, currentUser?.uid]);

  // Refetch every time this screen is focused, covers both "I opened my own
  // public profile again" and "I came back to a friend's profile after they
  // rated something", with StatNumber's resetKey keyed to targetId so
  // switching between two different people's profiles never shows a bogus
  // delta carried over from the last one.
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const displayName = profile?.name || route?.params?.userName || 'User';

  // --- Derived IMDb-style stats, matching the Profile tab ---
  // Recent-first (by when it was rated), not highest-rated-first, this
  // row is meant to read as "what they've been watching lately," and a
  // Firestore Timestamp exposes toMillis() when it arrived live, but comes
  // back as a plain {seconds,...} object from the AsyncStorage cache
  // (JSON can't round-trip a Timestamp), hence the fallback.
  const ratingMillis = (r) => (r.rating.createdAt?.toMillis ? r.rating.createdAt.toMillis() : (r.rating.createdAt?.seconds || 0) * 1000);
  const ratedSorted = [...ratings].sort((a, b) => ratingMillis(b) - ratingMillis(a));
  const genreCounts = {};
  // Taste leaves out shows with seasons still unrated.
  ratings.filter((r) => isFullyRated(r.rating)).forEach((r) => {
    (r.content.genres || []).forEach((g) => { genreCounts[g] = (genreCounts[g] || 0) + 1; });
  });
  const topGenres = Object.entries(genreCounts).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([g]) => g);
  const backdropPosters = ratedSorted.filter((r) => r.content.thumbnailUrl).slice(0, 3).map((r) => r.content.thumbnailUrl);
  const totalMinutes = ratings.reduce((sum, r) => sum + countedRuntimeMinutes(r.rating, r.content.runtimeMinutes), 0);
  const totalHours = Math.floor(totalMinutes / 60);

  // --- Privacy gates ---
  const isFriend = friendStatus === 'friends';
  const visArgs = { viewerUid: currentUser?.uid, targetUid: targetId, isFriend, privacy: targetPrivacy };
  const canSeeAccount = isSelf || canView({ ...visArgs, field: 'account' });
  const canSeeRatings = isSelf || canView({ ...visArgs, field: 'ratings' });
  const canSeeWatchlist = isSelf || canView({ ...visArgs, field: 'watchlist' });
  const canSeeRatingDistribution = isSelf || canView({ ...visArgs, field: 'ratingDistribution' });
  const canSeeHoursWatched = isSelf || canView({ ...visArgs, field: 'hoursWatched' });
  const canSeeFriendsCount = isSelf || canView({ ...visArgs, field: 'friendsCount' });
  const canSeeCompatibility = isSelf || canView({ ...visArgs, field: 'compatibility' });
  const canSeeTaste = isSelf || canView({ ...visArgs, field: 'taste' });
  const canSeeBadges = isSelf || canView({ ...visArgs, field: 'badges' });

  // Opens inside the current stack (every stack that hosts this screen also
  // registers ContentDetail) so the reverse morph returns to the exact card.
  const goToContent = (contentId, open) => goDetail(open, navigation, contentId);

  const handleAddFriend = async () => {
    Haptics.selectionAsync();
    setFriendStatus('outgoing');
    try {
      await sendFriendRequest({
        fromUid: currentUser.uid,
        fromName: currentUser.displayName || 'Someone',
        fromPhotoURL: currentUser.photoURL || null,
        toUid: targetId,
      });
    } catch (err) {
      setFriendStatus('none');
      Alert.alert("Couldn't send request", err.message);
    }
  };

  const handleRespond = async (accept) => {
    if (!incomingRequest) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setActionBusy(true);
    try {
      await respondToFriendRequest(incomingRequest.id, accept);
      setFriendStatus(accept ? 'friends' : 'none');
      setIncomingRequest(null);
      if (accept) load();
    } catch (err) {
      Alert.alert('Something went wrong', err.message);
    } finally {
      setActionBusy(false);
    }
  };

  const handleMessage = async () => {
    if (!currentUser) return;
    setMessaging(true);
    try {
      const chat = await createOrGetDirectChat(
        { uid: currentUser.uid, name: currentUser.displayName || 'You', photoURL: currentUser.photoURL || null },
        { uid: targetId, name: displayName, photoURL: profile?.photoURL || null }
      );
      navigation.navigate('Chats', {
        screen: 'Chat',
        params: { chatId: chat.id, title: displayName, photoURL: profile?.photoURL || null, otherUserId: targetId },
      });
    } catch (err) {
      Alert.alert("Couldn't open chat", err.message);
    } finally {
      setMessaging(false);
    }
  };

  if (loading) {
    return <PublicProfileSkeleton colors={colors} />;
  }

  if (loadError) {
    return (
      <View style={[styles.container, { backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 }]}>
        <CloudOff size={40} color={colors.textSecondary} />
        <Text style={{ color: colors.textSecondary, textAlign: 'center', fontFamily: 'Nunito' }}>Couldn't load this profile.</Text>
        <TouchableOpacity
          style={[styles.pillAccent, { backgroundColor: colors.primary }]}
          onPress={() => { setLoading(true); load(); }}
        >
          <Text style={styles.pillAccentText}>Try again</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // Nothing privacy-gated renders until we actually know what this person
  // has hidden, see privacyLoaded above for why. The skeleton itself has
  // nothing privacy-sensitive in it, so it's fine to keep showing here too.
  if (!isSelf && !privacyLoaded) {
    return <PublicProfileSkeleton colors={colors} />;
  }

  // Account set to Friends-only or No one, and the viewer doesn't qualify,
  // show just enough to still send a friend request, nothing else.
  if (!isSelf && !canSeeAccount) {
    return (
      <View style={[styles.container, { backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 }]}>
        {profile?.photoURL ? (
          <Image source={{ uri: profile.photoURL }} style={[styles.avatarImage, { borderColor: colors.bg }]} />
        ) : (
          <View style={[styles.avatar, { backgroundColor: `${colors.primary}33`, borderColor: colors.bg }]}>
            <Text style={[styles.avatarText, { color: colors.text }]}>{(displayName || '?')[0].toUpperCase()}</Text>
          </View>
        )}
        <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text }}>{displayName}</Text>
        <Lock size={22} color={colors.textSecondary} style={{ marginTop: 4 }} />
        <Text style={{ color: colors.textSecondary, textAlign: 'center', fontFamily: 'Nunito', maxWidth: 260 }}>
          This account is private.
        </Text>
        {friendStatus === 'none' && (
          <TouchableOpacity style={[styles.pillAccent, { backgroundColor: colors.primary, marginTop: 8 }]} onPress={handleAddFriend}>
            <UserPlus size={14} color="#fff" />
            <Text style={styles.pillAccentText}>Add friend</Text>
          </TouchableOpacity>
        )}
        {friendStatus === 'outgoing' && (
          <View style={[styles.pillMuted, { backgroundColor: colors.surface, borderColor: colors.surface, marginTop: 8 }]}>
            <Text style={[styles.pillMutedText, { color: colors.textSecondary }]}>Requested</Text>
          </View>
        )}
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
        <View style={styles.backdropWrap}>
          {backdropPosters.length > 0 ? (
            <View style={styles.backdropRow}>
              {[0, 1, 2].map((i) => (
                <Image
                  key={i}
                  source={backdropPosters[i] ? { uri: backdropPosters[i] } : undefined}
                  style={[styles.backdropPoster, !backdropPosters[i] && { backgroundColor: colors.surface }]}
                  blurRadius={2}
                />
              ))}
            </View>
          ) : (
            <View style={[styles.backdropRow, { backgroundColor: colors.surface }]} />
          )}
          <LinearGradient
            colors={['transparent', 'rgba(8,15,26,0.55)', colors.bg]}
            style={StyleSheet.absoluteFill}
          />
        </View>

        <View style={styles.header}>
          <View style={[styles.avatarWrap, null]}>
            {profile?.photoURL ? (
              <Image source={{ uri: profile.photoURL }} style={[styles.avatarImage, { borderColor: colors.bg }]} />
            ) : (
              <View style={[styles.avatar, { backgroundColor: `${colors.primary}33`, borderColor: colors.bg }]}>
                <Text style={[styles.avatarText, { color: colors.text }]}>{(displayName || '?')[0].toUpperCase()}</Text>
              </View>
            )}
          </View>
          <Text style={{ ...TYPOGRAPHY.heading, color: colors.text }}>{displayName}</Text>

          <View style={[styles.heroRow, { backgroundColor: colors.surface, borderColor: colors.surface }, null]}>
            {canSeeHoursWatched && <StatNumber value={totalHours} label="hours watched" />}
            {canSeeHoursWatched && canSeeRatings && <View style={[styles.heroDivider, { backgroundColor: colors.border }]} />}
            {canSeeRatings && <StatNumber value={ratings.length} label="titles rated" />}
            {canSeeRatings && canSeeFriendsCount && <View style={[styles.heroDivider, { backgroundColor: colors.border }]} />}
            {canSeeFriendsCount && <StatNumber value={friendCount} label="friends" />}
            {!canSeeHoursWatched && !canSeeRatings && !canSeeFriendsCount && (
              <PrivacyHiddenNote text="Stats are private" colors={colors} style={{ marginTop: 0 }} />
            )}
          </View>

          {isSelf ? (
            <View style={styles.actionsRow}>
              <TouchableOpacity onPress={() => navigation.navigate('Profile')} style={styles.actionBtn}>
                <Text style={{ color: colors.primary, fontFamily: 'Nunito-Bold' }}>Edit your profile</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.actionsRow}>
              {friendStatus === 'friends' && (
                <View style={[styles.pillMuted, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
                  <Text style={[styles.pillMutedText, { color: colors.textSecondary }]}>Friends</Text>
                </View>
              )}
              {friendStatus === 'outgoing' && (
                <View style={[styles.pillMuted, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
                  <Text style={[styles.pillMutedText, { color: colors.textSecondary }]}>Requested</Text>
                </View>
              )}
              {friendStatus === 'none' && (
                <TouchableOpacity style={[styles.pillAccent, { backgroundColor: colors.primary }]} onPress={handleAddFriend}>
                  <UserPlus size={14} color="#fff" />
                  <Text style={styles.pillAccentText}>Add friend</Text>
                </TouchableOpacity>
              )}
              {friendStatus === 'incoming' && (
                <>
                  <TouchableOpacity
                    style={[styles.pillMuted, { backgroundColor: colors.surface, borderColor: colors.surface }]}
                    disabled={actionBusy}
                    onPress={() => handleRespond(false)}
                  >
                    <Text style={[styles.pillMutedText, { color: colors.textSecondary }]}>Decline</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.pillAccent, { backgroundColor: colors.primary }]} disabled={actionBusy} onPress={() => handleRespond(true)}>
                    <Text style={styles.pillAccentText}>Accept</Text>
                  </TouchableOpacity>
                </>
              )}
              <TouchableOpacity
                style={[styles.pillAccentOutline, { borderColor: colors.primary }]}
                onPress={handleMessage}
                disabled={messaging}
              >
                {messaging ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <>
                    <MessageCircle size={14} color={colors.primary} />
                    <Text style={[styles.pillAccentOutlineText, { color: colors.primary }]}>Message</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          )}
        </View>

        {!isSelf && canSeeCompatibility && (compatibilityLoading || compatibility) && (
          <View style={{ paddingHorizontal: 24, marginTop: 8 }}>
            {compatibilityLoading ? (
              <CompatibilityCardSkeleton colors={colors} />
            ) : (
              <CompatibilityCard
                compatibility={compatibility}
                otherName={displayName}
                onPress={() => navigation.navigate('Compatibility', {
                  userIdA: currentUser?.uid,
                  userIdB: targetId,
                  nameA: currentUser?.displayName || 'You',
                  nameB: displayName,
                })}
              />
            )}
          </View>
        )}

        <View style={{ paddingHorizontal: 24, marginBottom: 4 }}>
          {canSeeBadges ? (
            <BadgeShelf userId={targetId} isSelf={isSelf} navigation={navigation} userName={displayName} />
          ) : (
            <PrivacyHiddenNote text="This person's badges are private." colors={colors} />
          )}
        </View>

        {topGenres.length > 0 && canSeeTaste && (
          <View style={{ paddingHorizontal: 24 }}>
            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>{isSelf ? 'Your Taste' : `${displayName}'s Taste`}</Text>
              <View style={styles.genreChipsRow}>
                {topGenres.map((g) => (
                  <View key={g} style={[styles.genreChip, { backgroundColor: `${colors.primary}1F`, borderColor: colors.border }]}>
                    <Text style={[styles.genreChipText, { color: colors.primary }]}>{g}</Text>
                  </View>
                ))}
              </View>
            </View>
          </View>
        )}

        {ratings.length > 0 && canSeeRatingDistribution && (
          <View style={{ paddingHorizontal: 24 }}>
            <RatingHistogram items={ratings} onSelectContent={(c) => goToContent(c.id)} />
          </View>
        )}

        {/* Public Duels & Lists, only ever shows what the Worker/Firestore
            rules already consider public (see the load() comment above),
            so there's no extra privacy flag to gate this on. Each section
            quietly skips itself once loaded if there's nothing public to
            show, rather than announcing an empty state. */}
        {!isSelf && (publicDuelsLoading || publicDuels.length > 0) && (
          <View style={{ marginBottom: 24, paddingHorizontal: 24 }}>
            <View style={styles.sectionHeaderRow}>
              <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text }}>Duels</Text>
            </View>
            {publicDuelsLoading ? (
              <PosterRowSkeleton posterWidth={POSTER_WIDTH} count={3} gap={GRID_GAP} />
            ) : (
              <FlatList
                data={publicDuels}
                keyExtractor={(d) => d.id}
                horizontal
                {...tabSwipeGuardProps}
                showsHorizontalScrollIndicator={false}
                ItemSeparatorComponent={() => <View style={{ width: GRID_GAP }} />}
                renderItem={({ item }) => (
                  <View style={{ width: 300 }}>
                    <DuelCard
                      duel={item}
                      namesByUid={{ [targetId]: profile?.name, [currentUser?.uid]: 'You' }}
                      onPress={() => navigation.navigate('DuelDetail', { duelId: item.id })} />
                  </View>
                )}
              />
            )}
          </View>
        )}

        {!isSelf && (publicListsLoading || publicLists.length > 0) && (
          <View style={{ marginBottom: 24, paddingHorizontal: 24 }}>
            <View style={styles.sectionHeaderRow}>
              <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text }}>Lists</Text>
            </View>
            {publicListsLoading ? (
              <PosterRowSkeleton posterWidth={POSTER_WIDTH} count={3} gap={GRID_GAP} />
            ) : (
              <FlatList
                data={publicLists}
                keyExtractor={(l) => l.id}
                horizontal
                {...tabSwipeGuardProps}
                showsHorizontalScrollIndicator={false}
                ItemSeparatorComponent={() => <View style={{ width: GRID_GAP }} />}
                renderItem={({ item }) => (
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={() => navigation.navigate('ListDetail', { listId: item.id })}
                    style={{ width: 160, borderRadius: 16, borderWidth: 1, borderColor: colors.surface, backgroundColor: colors.surface, padding: 14 }}
                  >
                    <ListMusic size={16} color={colors.primary} />
                    <Text style={{ ...TYPOGRAPHY.bodySmallBold, color: colors.text, marginTop: 8 }} numberOfLines={2}>{item.title}</Text>
                    <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 4 }}>{item.itemCount || 0} titles</Text>
                  </TouchableOpacity>
                )}
              />
            )}
          </View>
        )}

        {(watchlist.length > 0 || !canSeeWatchlist) && (
          <View style={{ marginBottom: 24, paddingHorizontal: 24 }}>
            <View style={styles.sectionHeaderRow}>
              <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text }}>
                Watchlist{canSeeWatchlist ? ` (${watchlist.length})` : ''}
              </Text>
              {canSeeWatchlist && watchlist.length > PREVIEW_COUNT && (
                <TouchableOpacity onPress={() => navigation.navigate('Home', { screen: 'WatchlistGrid', params: { userId: targetId, userName: displayName } })}>
                  <Text style={[styles.seeAll, { color: colors.primary }]}>See all</Text>
                </TouchableOpacity>
              )}
            </View>
            {!canSeeWatchlist ? (
              <PrivacyHiddenNote text={`${displayName} has kept their watchlist private.`} colors={colors} />
            ) : (
              <FlatList
                data={watchlist.slice(0, PREVIEW_COUNT)}
                horizontal
                {...tabSwipeGuardProps}
                showsHorizontalScrollIndicator={false}
                keyExtractor={(item) => item.contentId}
                contentContainerStyle={{ gap: GRID_GAP }}
                renderItem={({ item }) => (
                  <MorphSource style={{ width: POSTER_WIDTH }} box={{ x: 0, y: 0, w: POSTER_WIDTH, h: POSTER_WIDTH * 1.5 }} radius={10} poster={item.thumbnailUrl} nativeImage>
                  {(open) => (
                  <TouchableOpacity style={{ width: POSTER_WIDTH }} activeOpacity={0.85} onPress={() => goToContent(item.contentId, open)}>
                    {item.thumbnailUrl ? (
                      <Image source={{ uri: item.thumbnailUrl }} style={[styles.posterImage, { backgroundColor: colors.surface }]} />
                    ) : (
                      <View style={[styles.posterImage, styles.posterPlaceholder, { backgroundColor: colors.surface }]}>
                        <Film size={22} color={colors.textSecondary} />
                      </View>
                    )}
                    <Text style={[styles.posterTitle, { color: colors.text }]} numberOfLines={1}>{item.contentName}</Text>
                  </TouchableOpacity>
                  )}
                  </MorphSource>
                )}
              />
            )}
          </View>
        )}

        <View style={{ paddingHorizontal: 24 }}>
          <View style={styles.sectionHeaderRow}>
            <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text }}>{isSelf ? 'Your ratings' : `${displayName}'s ratings`}</Text>
            {canSeeRatings && ratedSorted.length > PREVIEW_COUNT && (
              <TouchableOpacity onPress={() => navigation.navigate('Home', { screen: 'RatingsGrid', params: { userId: targetId, userName: displayName } })}>
                <Text style={[styles.seeAll, { color: colors.primary }]}>See all</Text>
              </TouchableOpacity>
            )}
          </View>
          {!canSeeRatings ? (
            <PrivacyHiddenNote text={`${displayName} has kept their ratings private.`} colors={colors} />
          ) : ratedSorted.length > 0 ? (
            <FlatList
              data={ratedSorted.slice(0, PREVIEW_COUNT)}
              horizontal
              {...tabSwipeGuardProps}
              showsHorizontalScrollIndicator={false}
              keyExtractor={(item) => item.content.id}
              contentContainerStyle={{ gap: GRID_GAP }}
              renderItem={({ item }) => (
                <MorphSource
                  style={{ width: POSTER_WIDTH }}
                  box={{ x: 0, y: 0, w: POSTER_WIDTH, h: POSTER_WIDTH * 1.5 }}
                  radius={10}
                  poster={item.content.thumbnailUrl}
                  nativeImage
                  decor={(
                    <View style={styles.posterBadgeWrap}>
                      <RatingBadge rating={item.rating.stars} size="sm" />
                    </View>
                  )}
                >
                {(open) => (
                <TouchableOpacity style={{ width: POSTER_WIDTH }} activeOpacity={0.85} onPress={() => goToContent(item.content.id, open)}>
                  {item.content.thumbnailUrl ? (
                    <Image source={{ uri: item.content.thumbnailUrl }} style={[styles.posterImage, { backgroundColor: colors.surface }]} />
                  ) : (
                    <View style={[styles.posterImage, styles.posterPlaceholder, { backgroundColor: colors.surface }]}>
                      <Film size={22} color={colors.textSecondary} />
                    </View>
                  )}
                  <View style={styles.posterBadgeWrap}>
                    <RatingBadge rating={item.rating.stars} size="sm" />
                  </View>
                  <Text style={[styles.posterTitle, { color: colors.text }]} numberOfLines={1}>{item.content.name}</Text>
                </TouchableOpacity>
                )}
                </MorphSource>
              )}
            />
          ) : (
            <Text style={{ fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito', paddingTop: 8 }}>
              {isSelf ? "You haven't rated anything yet." : `${displayName} hasn't rated anything yet.`}
            </Text>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  backdropWrap: { height: BACKDROP_HEIGHT, width: '100%' },
  backdropRow: { flex: 1, flexDirection: 'row' },
  backdropPoster: { flex: 1, height: '100%' },
  header: {
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingBottom: 16,
    marginTop: -(AVATAR_SIZE / 2),
  },
  avatarWrap: { width: AVATAR_SIZE, height: AVATAR_SIZE, marginBottom: 8 },
  avatarImage: {
    width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: AVATAR_SIZE / 2,
    borderWidth: 3,
  },
  avatar: {
    width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: AVATAR_SIZE / 2,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 3,
  },
  avatarText: { fontSize: 36, fontFamily: 'Fredoka-SemiBold' },
  card: {
    borderRadius: 16, borderWidth: 1,
    padding: 16, marginBottom: 24,
  },
  cardTitle: { ...TYPOGRAPHY.bodySmallBold, marginBottom: 8 },
  genreChipsRow: { flexDirection: 'row', gap: 4, flexWrap: 'wrap' },
  genreChip: {
    paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999,
    borderWidth: 1,
  },
  genreChipText: { ...TYPOGRAPHY.overline },
  heroRow: {
    flexDirection: 'row', alignItems: 'center', marginTop: 24,
    borderRadius: 22, borderWidth: 1,
    paddingVertical: 24, width: '100%',
  },
  heroDivider: { width: 1, height: 40 },
  actionsRow: { flexDirection: 'row', gap: 8, marginTop: 16, flexWrap: 'wrap', justifyContent: 'center' },
  actionBtn: { paddingVertical: 4 },
  pillAccent: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingHorizontal: 16, paddingVertical: 8,
    borderRadius: 999,
  },
  pillAccentText: { color: '#fff', ...TYPOGRAPHY.captionBold },
  pillAccentOutline: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    borderWidth: 1, paddingHorizontal: 16, paddingVertical: 8,
    borderRadius: 999,
  },
  pillAccentOutlineText: { ...TYPOGRAPHY.captionBold },
  pillMuted: {
    paddingHorizontal: 16, paddingVertical: 8,
    borderRadius: 999, borderWidth: 1,
  },
  pillMutedText: { ...TYPOGRAPHY.captionBold },
  sectionHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  seeAll: { ...TYPOGRAPHY.captionBold },
  posterImage: { width: POSTER_WIDTH, height: POSTER_WIDTH * 1.5, borderRadius: 10 },
  posterPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  posterBadgeWrap: { position: 'absolute', top: 4, right: 4 },
  posterTitle: { ...TYPOGRAPHY.overline, marginTop: 4 },
});
