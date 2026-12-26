import React, { useState, useCallback, useRef, useEffect } from 'react';
import { View, Text, FlatList, TouchableOpacity, Dimensions, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { Plus, ListMusic, Lock, Globe, Film } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useThemeColors } from '../theme/palette';
import { SPACING, RADIUS, shadow, TYPOGRAPHY } from '../theme/tokens';
import { getUserLists } from '../services/db';
import { auth } from '../services/firebase';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const GAP = 14;
const CARD_WIDTH = (SCREEN_WIDTH - SPACING.base * 2 - GAP) / 2;

export const MY_LISTS_CACHE_KEY = (uid) => `my_lists_snapshot_${uid || 'guest'}`;

function coverFor(list) {
  return list.coverUrl || list.items?.[0]?.thumbnailUrl || null;
}

function ListCard({ list, onPress }) {
  const colors = useThemeColors();
  const cover = coverFor(list);
  return (
    <TouchableOpacity
      style={{ width: CARD_WIDTH }}
      activeOpacity={0.85}
      onPress={() => { Haptics.selectionAsync(); onPress(list); }}
    >
      <View style={[{ width: CARD_WIDTH, height: CARD_WIDTH * 1.15, borderRadius: RADIUS.md, overflow: 'hidden', backgroundColor: colors.surface }, shadow(colors, 'subtle')]}>
        {cover ? (
          <Image source={{ uri: cover }} style={{ flex: 1 }} contentFit="cover" transition={150} cachePolicy="memory-disk" />
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <ListMusic size={28} color={colors.textSecondary} />
          </View>
        )}
        <View style={{ position: 'absolute', top: 8, right: 8, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: RADIUS.pill, padding: 5 }}>
          {list.isPublic ? <Globe size={11} color="#fff" /> : <Lock size={11} color="#fff" />}
        </View>
      </View>
      <Text style={{ color: colors.text, ...TYPOGRAPHY.bodySmallBold, marginTop: SPACING.sm }} numberOfLines={1}>{list.title}</Text>
      <Text style={{ color: colors.textSecondary, fontSize: 12, marginTop: 1, fontFamily: 'Nunito' }}>
        {list.itemCount || 0} title{list.itemCount === 1 ? '' : 's'}
      </Text>
    </TouchableOpacity>
  );
}

export default function MyListsScreen({ navigation }) {
  const colors = useThemeColors();
  const [lists, setLists] = useState([]);
  const [loading, setLoading] = useState(true);
  const [cursor, setCursor] = useState(null);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const liveLoadedRef = useRef(false);

  // Cache-then-refresh, same pattern as Home/Profile — own lists rarely
  // change between visits, so a blocking skeleton every single time was
  // pure friction. Show the last-known set instantly, refresh underneath.
  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    AsyncStorage.getItem(MY_LISTS_CACHE_KEY(uid)).then((raw) => {
      if (!raw || liveLoadedRef.current) return;
      try {
        const cached = JSON.parse(raw);
        setLists(cached.lists || []);
        setLoading(false);
      } catch {
        // corrupt cache — ignore, live fetch will populate normally
      }
    });
  }, []);

  const load = useCallback(async () => {
    const uid = auth.currentUser?.uid;
    if (!uid) { setLoading(false); return; }
    const { lists: firstPage, cursor: nextCursor, hasMore: more } = await getUserLists(uid).catch(() => ({ lists: [], cursor: null, hasMore: false }));
    liveLoadedRef.current = true;
    setLists(firstPage);
    setCursor(nextCursor);
    setHasMore(more);
    setLoading(false);
    AsyncStorage.setItem(MY_LISTS_CACHE_KEY(uid), JSON.stringify({ lists: firstPage })).catch(() => {});
  }, []);

  const loadMore = async () => {
    const uid = auth.currentUser?.uid;
    if (!uid || loadingMore || !hasMore || !cursor) return;
    setLoadingMore(true);
    const { lists: nextPage, cursor: nextCursor, hasMore: more } = await getUserLists(uid, { cursor }).catch(() => ({ lists: [], cursor: null, hasMore: false }));
    setLists((prev) => [...prev, ...nextPage]);
    setCursor(nextCursor);
    setHasMore(more);
    setLoadingMore(false);
  };

  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <FlatList
        data={lists}
        keyExtractor={(l) => l.id}
        numColumns={2}
        contentContainerStyle={{ padding: SPACING.base, paddingBottom: 40 }}
        columnWrapperStyle={{ gap: GAP, marginBottom: SPACING.lg }}
        onEndReachedThreshold={0.4}
        onEndReached={loadMore}
        ListFooterComponent={loadingMore ? <ActivityIndicator color={colors.primary} style={{ marginTop: SPACING.sm }} /> : null}
        ListHeaderComponent={
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => { Haptics.selectionAsync(); navigation.navigate('CreateList'); }}
            style={[
              { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm, borderRadius: RADIUS.md, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.primary, paddingVertical: SPACING.base, marginBottom: SPACING.lg },
            ]}
          >
            <Plus size={18} color={colors.primary} />
            <Text style={{ color: colors.primary, ...TYPOGRAPHY.bodySmallBold }}>New list</Text>
          </TouchableOpacity>
        }
        ListEmptyComponent={
          !loading && (
            <View style={{ alignItems: 'center', paddingTop: SPACING.xl }}>
              <Film size={40} color={colors.textSecondary} />
              <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.bodySmall, marginTop: SPACING.md, textAlign: 'center' }}>
                No lists yet.{'\n'}Build a "Top 10" or a genre roundup to get started.
              </Text>
            </View>
          )
        }
        renderItem={({ item }) => (
          <ListCard list={item} onPress={(l) => navigation.navigate('ListDetail', { listId: l.id })} />
        )}
      />
    </View>
  );
}
