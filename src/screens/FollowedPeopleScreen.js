import { tabSwipeGuardProps } from '../services/tabSwipeLock';
import React, { useState, useCallback, useRef, useEffect } from 'react';
import { View, Text, FlatList, TouchableOpacity, ActivityIndicator, Dimensions } from 'react-native';
import { Image } from 'expo-image';
import { MorphSource, runMorph } from '../components/CardMorph';
import { User, Users, Sparkles, Film } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useThemeColors } from '../theme/palette';
import { SPACING, RADIUS, TYPOGRAPHY } from '../theme/tokens';
import FollowButton from '../components/FollowButton';
import { getFollowedPeoplePage, unfollowPerson, ensureContentDoc } from '../services/db';
import { getNewFromFollowedPeople } from '../services/tmdb';
import { auth } from '../services/firebase';
import { useIsScreenFocused } from '../hooks/useIsScreenFocused';

export const FOLLOWED_PEOPLE_CACHE_KEY = (uid) => `followed_people_snapshot_${uid || 'guest'}`;

const NEW_POSTER_WIDTH = 108;

function NewFromFollowedRow({ items, onOpen, openingId, colors }) {
  if (!items.length) return null;
  return (
    <View style={{ marginBottom: SPACING.lg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: SPACING.base, marginBottom: SPACING.sm }}>
        <Sparkles size={15} color={colors.primary} />
        <Text style={{ color: colors.text, fontSize: 16, fontFamily: 'Fredoka-SemiBold' }}>New from people you follow</Text>
      </View>
      <FlatList
        horizontal
        {...tabSwipeGuardProps}
        data={items}
        keyExtractor={(item) => `${item.mediaType}-${item.tmdbId}`}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: SPACING.base, gap: SPACING.md }}
        renderItem={({ item }) => (
          <MorphSource
            style={{ width: NEW_POSTER_WIDTH }}
            box={{ x: 0, y: 0, w: NEW_POSTER_WIDTH, h: NEW_POSTER_WIDTH * 1.5 }}
            radius={RADIUS.sm}
            poster={item.posterUrl}
          >
          {(open) => (
          <TouchableOpacity
            activeOpacity={0.85}
            disabled={openingId === item.tmdbId}
            onPress={() => onOpen(item, open)}
            style={{ width: NEW_POSTER_WIDTH }}
          >
            {item.posterUrl ? (
              <Image source={{ uri: item.posterUrl }} style={{ width: NEW_POSTER_WIDTH, height: NEW_POSTER_WIDTH * 1.5, borderRadius: RADIUS.sm, backgroundColor: colors.surface }} contentFit="cover" transition={150} cachePolicy="memory-disk" />
            ) : (
              <View style={{ width: NEW_POSTER_WIDTH, height: NEW_POSTER_WIDTH * 1.5, borderRadius: RADIUS.sm, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }}>
                <Film size={20} color={colors.textSecondary} />
              </View>
            )}
            {openingId === item.tmdbId && (
              <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: NEW_POSTER_WIDTH * 1.5, borderRadius: RADIUS.sm, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' }}>
                <ActivityIndicator size="small" color="#fff" />
              </View>
            )}
            <Text style={{ color: colors.text, fontSize: 11.5, fontFamily: 'Nunito-Bold', marginTop: SPACING.xs }} numberOfLines={1}>{item.name}</Text>
            {item.year ? <Text style={{ color: colors.textSecondary, fontSize: 10.5, fontFamily: 'Nunito' }}>{item.year}</Text> : null}
          </TouchableOpacity>
          )}
          </MorphSource>
        )}
      />
    </View>
  );
}

function PersonRow({ person, onOpen, onUnfollow, busy, colors }) {
  return (
    <TouchableOpacity
      activeOpacity={0.75}
      onPress={() => onOpen(person)}
      style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.md, paddingHorizontal: SPACING.base, paddingVertical: 10 }}
    >
      {person.profileUrl ? (
        <Image source={{ uri: person.profileUrl }} style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: colors.surface }} contentFit="cover" cachePolicy="memory-disk" />
      ) : (
        <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }}>
          <User size={20} color={colors.textSecondary} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.text, ...TYPOGRAPHY.bodySmallBold }} numberOfLines={1}>{person.name}</Text>
        {!!person.department && (
          <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, marginTop: 1 }}>{person.department}</Text>
        )}
      </View>
      <FollowButton size="sm" isFollowing busy={busy} onToggle={() => onUnfollow(person)} />
    </TouchableOpacity>
  );
}

export default function FollowedPeopleScreen({ navigation }) {
  const colors = useThemeColors();
  const [people, setPeople] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyPersonId, setBusyPersonId] = useState(null);
  const [newItems, setNewItems] = useState([]);
  const [newLoading, setNewLoading] = useState(false);
  const [openingTmdbId, setOpeningTmdbId] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const isFocused = useIsScreenFocused();
  const liveLoadedRef = useRef(false);

  // Cache-then-refresh, same pattern as Home/Profile, this screen used to
  // show a blocking skeleton on every single visit even though "who you
  // follow" barely changes between sessions. Show last-known people
  // instantly from AsyncStorage, then quietly refresh live underneath.
  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    AsyncStorage.getItem(FOLLOWED_PEOPLE_CACHE_KEY(uid)).then((raw) => {
      if (!raw || liveLoadedRef.current) return;
      try {
        const cached = JSON.parse(raw);
        setPeople(cached.people || []);
        setLoading(false);
      } catch {
        // corrupt cache, ignore, live fetch will populate normally
      }
    });
  }, []);

  const load = useCallback(async () => {
    const uid = auth.currentUser?.uid;
    if (!uid) { setLoading(false); return; }
    const { people: firstPage, cursor: nextCursor, hasMore: more } = await getFollowedPeoplePage(uid).catch(() => ({ people: [], cursor: null, hasMore: false }));
    liveLoadedRef.current = true;
    setPeople(firstPage);
    setCursor(nextCursor);
    setHasMore(more);
    setLoading(false);
    AsyncStorage.setItem(FOLLOWED_PEOPLE_CACHE_KEY(uid), JSON.stringify({ people: firstPage })).catch(() => {});

    if (firstPage.length > 0) {
      setNewLoading(true);
      getNewFromFollowedPeople(firstPage.map((p) => p.personId))
        .then(setNewItems)
        .catch(() => setNewItems([]))
        .finally(() => setNewLoading(false));
    } else {
      setNewItems([]);
    }
  }, []);

  const loadMore = async () => {
    const uid = auth.currentUser?.uid;
    if (!uid || loadingMore || !hasMore || !cursor) return;
    setLoadingMore(true);
    const { people: nextPage, cursor: nextCursor, hasMore: more } = await getFollowedPeoplePage(uid, { cursor }).catch(() => ({ people: [], cursor: null, hasMore: false }));
    setPeople((prev) => [...prev, ...nextPage]);
    setCursor(nextCursor);
    setHasMore(more);
    setLoadingMore(false);
  };

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const openPerson = (person) => {
    Haptics.selectionAsync();
    navigation.navigate('Actor', { personId: person.personId, personName: person.name, profileUrl: person.profileUrl, department: person.department });
  };

  const unfollow = async (person) => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setBusyPersonId(person.personId);
    setPeople((prev) => prev.filter((p) => p.personId !== person.personId));
    try {
      await unfollowPerson(uid, person.personId);
    } catch {
      setPeople((prev) => [...prev, person]);
    } finally {
      setBusyPersonId(null);
    }
  };

  const openTitle = async (item, open) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setOpeningTmdbId(item.tmdbId);
    // Resolves to the navigate function (or null on failure); with `open`
    // (card-morph) it runs in parallel with the animation.
    const work = async () => {
    try {
      const user = auth.currentUser;
      const contentDoc = await ensureContentDoc({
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
      return () => {
        if (isFocused.current) navigation.navigate('ContentDetail', { contentId: contentDoc.id, morph: !!open });
      };
    } catch (err) {
      return null;
    } finally {
      setOpeningTmdbId(null);
    }
    };
    await runMorph(open, work);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <FlatList
        data={people}
        keyExtractor={(p) => p.personId}
        contentContainerStyle={{ paddingTop: SPACING.base, paddingBottom: 40 }}
        onEndReachedThreshold={0.4}
        onEndReached={loadMore}
        ListFooterComponent={loadingMore ? <ActivityIndicator color={colors.primary} style={{ marginTop: SPACING.sm }} /> : null}
        ListHeaderComponent={
          (newLoading || newItems.length > 0) ? (
            newLoading ? (
              <View style={{ paddingHorizontal: SPACING.base, marginBottom: SPACING.lg }}>
                <ActivityIndicator color={colors.primary} />
              </View>
            ) : (
              <NewFromFollowedRow items={newItems} onOpen={openTitle} openingId={openingTmdbId} colors={colors} />
            )
          ) : null
        }
        ListEmptyComponent={
          !loading && (
            <View style={{ alignItems: 'center', paddingTop: SPACING.xl, paddingHorizontal: SPACING.lg }}>
              <Users size={36} color={colors.textSecondary} />
              <Text style={{ color: colors.text, ...TYPOGRAPHY.bodyBold, marginTop: SPACING.md, textAlign: 'center' }}>
                Not following anyone yet
              </Text>
              <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, marginTop: SPACING.xs, textAlign: 'center', lineHeight: 19 }}>
                Follow actors and directors from search, or from the cast list on any title, to get their new work here.
              </Text>
            </View>
          )
        }
        renderItem={({ item }) => (
          <PersonRow person={item} onOpen={openPerson} onUnfollow={unfollow} busy={busyPersonId === item.personId} colors={colors} />
        )}
      />
    </View>
  );
}
