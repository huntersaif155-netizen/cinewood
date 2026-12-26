import React, { useState, useCallback, useRef, useEffect } from 'react';
import { View, Text, FlatList, TouchableOpacity, Dimensions, ActivityIndicator, RefreshControl } from 'react-native';
import { Compass, Bookmark, Bell, Sparkles } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useThemeColors } from '../theme/palette';
import { SPACING, RADIUS, TYPOGRAPHY } from '../theme/tokens';
import { SkeletonBlock } from '../components/Skeleton';
import PublicListCard from '../components/PublicListCard';
import { getPublicLists, getSavedListsForUser, getFollowedListsForUser } from '../services/db';
import { auth } from '../services/firebase';

export const COLLECTIONS_CACHE_KEY = (uid) => `collections_snapshot_${uid || 'guest'}`;

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const GAP = 14;
const CARD_WIDTH = (SCREEN_WIDTH - SPACING.base * 2 - GAP) / 2;

const TABS = [
  { key: 'discover', label: 'Discover', icon: Compass },
  { key: 'saved', label: 'Saved', icon: Bookmark },
  { key: 'following', label: 'Following', icon: Bell },
];

function GridSkeleton() {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP, paddingHorizontal: SPACING.base, paddingTop: SPACING.base }}>
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={{ width: CARD_WIDTH }}>
          <SkeletonBlock width={CARD_WIDTH} height={CARD_WIDTH * 1.1} radius={RADIUS.md} />
          <SkeletonBlock width={CARD_WIDTH * 0.8} height={13} radius={4} style={{ marginTop: SPACING.sm }} />
          <SkeletonBlock width={CARD_WIDTH * 0.5} height={11} radius={4} style={{ marginTop: 6 }} />
        </View>
      ))}
    </View>
  );
}

function EmptyState({ icon: Icon, title, subtitle, colors }) {
  return (
    <View style={{ alignItems: 'center', paddingTop: SPACING.xl, paddingHorizontal: SPACING.lg }}>
      <Icon size={36} color={colors.textSecondary} />
      <Text style={{ color: colors.text, ...TYPOGRAPHY.bodyBold, marginTop: SPACING.md, textAlign: 'center' }}>{title}</Text>
      <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, marginTop: SPACING.xs, textAlign: 'center', lineHeight: 19 }}>{subtitle}</Text>
    </View>
  );
}

export default function CollectionsScreen({ navigation }) {
  const colors = useThemeColors();
  const [tab, setTab] = useState('discover');

  const [discoverLists, setDiscoverLists] = useState([]);
  const [discoverCursor, setDiscoverCursor] = useState(null);
  const [discoverHasMore, setDiscoverHasMore] = useState(true);
  const [discoverLoading, setDiscoverLoading] = useState(true);
  const [discoverLoadingMore, setDiscoverLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [savedLists, setSavedLists] = useState([]);
  const [savedLoading, setSavedLoading] = useState(true);
  const [followedLists, setFollowedLists] = useState([]);
  const [followedLoading, setFollowedLoading] = useState(true);

  const initialDiscoverLoaded = useRef(false);
  const liveLoadedRef = useRef({ discover: false, saved: false, following: false });

  // Cache-then-refresh, same pattern as Home/Profile — each tab's last-
  // known set shows instantly from AsyncStorage while the live fetch
  // refreshes it underneath, instead of a blocking skeleton every visit.
  useEffect(() => {
    const uid = auth.currentUser?.uid;
    AsyncStorage.getItem(COLLECTIONS_CACHE_KEY(uid)).then((raw) => {
      if (!raw) return;
      try {
        const cached = JSON.parse(raw);
        if (!liveLoadedRef.current.discover && cached.discoverLists) {
          setDiscoverLists(cached.discoverLists);
          setDiscoverLoading(false);
        }
        if (!liveLoadedRef.current.saved && cached.savedLists) {
          setSavedLists(cached.savedLists);
          setSavedLoading(false);
        }
        if (!liveLoadedRef.current.following && cached.followedLists) {
          setFollowedLists(cached.followedLists);
          setFollowedLoading(false);
        }
      } catch {
        // corrupt cache — ignore, live fetch will populate normally
      }
    });
  }, []);

  const persistCache = (partial) => {
    const uid = auth.currentUser?.uid;
    AsyncStorage.getItem(COLLECTIONS_CACHE_KEY(uid)).then((raw) => {
      let existing = {};
      try { existing = raw ? JSON.parse(raw) : {}; } catch { existing = {}; }
      AsyncStorage.setItem(COLLECTIONS_CACHE_KEY(uid), JSON.stringify({ ...existing, ...partial })).catch(() => {});
    });
  };

  const loadDiscoverFirstPage = useCallback(async () => {
    const { lists, cursor, hasMore } = await getPublicLists().catch(() => ({ lists: [], cursor: null, hasMore: false }));
    liveLoadedRef.current.discover = true;
    setDiscoverLists(lists);
    setDiscoverCursor(cursor);
    setDiscoverHasMore(hasMore);
    setDiscoverLoading(false);
    initialDiscoverLoaded.current = true;
    persistCache({ discoverLists: lists });
  }, []);

  const loadMoreDiscover = async () => {
    if (discoverLoadingMore || !discoverHasMore || !discoverCursor) return;
    setDiscoverLoadingMore(true);
    const { lists, cursor, hasMore } = await getPublicLists({ cursor: discoverCursor }).catch(() => ({ lists: [], cursor: null, hasMore: false }));
    setDiscoverLists((prev) => [...prev, ...lists]);
    setDiscoverCursor(cursor);
    setDiscoverHasMore(hasMore);
    setDiscoverLoadingMore(false);
  };

  const onRefreshDiscover = async () => {
    setRefreshing(true);
    await loadDiscoverFirstPage();
    setRefreshing(false);
  };

  useFocusEffect(
    useCallback(() => {
      if (!initialDiscoverLoaded.current) loadDiscoverFirstPage();
    }, [loadDiscoverFirstPage])
  );

  useFocusEffect(
    useCallback(() => {
      const uid = auth.currentUser?.uid;
      if (tab === 'saved') {
        getSavedListsForUser(uid).then((lists) => {
          liveLoadedRef.current.saved = true;
          setSavedLists(lists);
          setSavedLoading(false);
          persistCache({ savedLists: lists });
        }).catch(() => { setSavedLists([]); setSavedLoading(false); });
      } else if (tab === 'following') {
        getFollowedListsForUser(uid).then((lists) => {
          liveLoadedRef.current.following = true;
          setFollowedLists(lists);
          setFollowedLoading(false);
          persistCache({ followedLists: lists });
        }).catch(() => { setFollowedLists([]); setFollowedLoading(false); });
      }
    }, [tab])
  );

  const openList = (list) => navigation.navigate('ListDetail', { listId: list.id });

  const renderTabContent = () => {
    if (tab === 'discover') {
      if (discoverLoading) return <GridSkeleton />;
      if (discoverLists.length === 0) {
        return (
          <EmptyState
            icon={Sparkles}
            title="No public collections yet"
            subtitle="Be the first — publish one of your lists and it'll show up here for everyone to browse."
            colors={colors}
          />
        );
      }
      return (
        <FlatList
          data={discoverLists}
          keyExtractor={(l) => l.id}
          numColumns={2}
          contentContainerStyle={{ padding: SPACING.base, paddingBottom: 40 }}
          columnWrapperStyle={{ gap: GAP, marginBottom: SPACING.lg }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefreshDiscover} tintColor={colors.primary} />}
          onEndReachedThreshold={0.4}
          onEndReached={loadMoreDiscover}
          ListFooterComponent={discoverLoadingMore ? <ActivityIndicator color={colors.primary} style={{ marginTop: SPACING.sm }} /> : null}
          renderItem={({ item }) => <PublicListCard list={item} width={CARD_WIDTH} onPress={openList} />}
        />
      );
    }

    if (tab === 'saved') {
      if (savedLoading) return <GridSkeleton />;
      if (savedLists.length === 0) {
        return (
          <EmptyState
            icon={Bookmark}
            title="Nothing saved yet"
            subtitle="Save a public list from its page to keep it handy here."
            colors={colors}
          />
        );
      }
      return (
        <FlatList
          data={savedLists}
          keyExtractor={(l) => l.id}
          numColumns={2}
          contentContainerStyle={{ padding: SPACING.base, paddingBottom: 40 }}
          columnWrapperStyle={{ gap: GAP, marginBottom: SPACING.lg }}
          renderItem={({ item }) => <PublicListCard list={item} width={CARD_WIDTH} onPress={openList} />}
        />
      );
    }

    if (followedLoading) return <GridSkeleton />;
    if (followedLists.length === 0) {
      return (
        <EmptyState
          icon={Bell}
          title="Not following any collections"
          subtitle="Follow a public list to get its updates without saving it to your own shelf."
          colors={colors}
        />
      );
    }
    return (
      <FlatList
        data={followedLists}
        keyExtractor={(l) => l.id}
        numColumns={2}
        contentContainerStyle={{ padding: SPACING.base, paddingBottom: 40 }}
        columnWrapperStyle={{ gap: GAP, marginBottom: SPACING.lg }}
        renderItem={({ item }) => <PublicListCard list={item} width={CARD_WIDTH} onPress={openList} />}
      />
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ flexDirection: 'row', paddingHorizontal: SPACING.base, paddingTop: SPACING.sm, gap: SPACING.sm }}>
        {TABS.map((t) => {
          const active = tab === t.key;
          const TabIcon = t.icon;
          return (
            <TouchableOpacity
              key={t.key}
              onPress={() => { Haptics.selectionAsync(); setTab(t.key); }}
              style={{
                flexDirection: 'row', alignItems: 'center', gap: 6,
                paddingVertical: SPACING.sm, paddingHorizontal: 14, borderRadius: RADIUS.pill,
                borderWidth: 1, borderColor: active ? colors.primary : colors.border,
                backgroundColor: active ? `${colors.primary}1A` : colors.surface,
              }}
            >
              <TabIcon size={14} color={active ? colors.primary : colors.textSecondary} />
              <Text style={{ color: active ? colors.primary : colors.textSecondary, ...TYPOGRAPHY.captionBold }}>{t.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {renderTabContent()}
    </View>
  );
}
