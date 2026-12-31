import Reanimated, { FadeIn } from 'react-native-reanimated';
import PosterGridSkeleton from '../components/PosterGridSkeleton';
import React, { useEffect, useMemo, useState, useLayoutEffect } from 'react';
import { View, Text, FlatList, TouchableOpacity, Dimensions, ActivityIndicator, Alert, Share } from 'react-native';
import { Image } from 'expo-image';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { MorphSource, goDetail } from '../components/CardMorph';
import {
  Film, SlidersHorizontal, ChevronDown, ChevronUp, MoreVertical,
  CheckCircle2, Circle, MessageCircle, Link2, Trash2,
} from 'lucide-react-native';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, RADIUS, SPACING, shadow } from '../theme/tokens';
import { auth } from '../services/firebase';
import { getWatchlist, getAllContent, removeFromWatchlist } from '../services/db';
import { buildContentLink } from '../services/deepLinking';
import Buttercup from '../components/Buttercup';
import LibrarySearchBar from '../components/LibrarySearchBar';
import { FilterChipRow, FilterGroup } from '../components/FilterChipRow';
import AttachToChatModal from './ContentDetailScreen/AttachToChatModal';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const GRID_GAP = 10;
const GRID_COLUMNS = 3;
const SCREEN_PADDING = 20;
const POSTER_WIDTH = (SCREEN_WIDTH - SCREEN_PADDING * 2 - GRID_GAP * (GRID_COLUMNS - 1)) / GRID_COLUMNS;
const PAGE_SIZE = 30;

const TYPE_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'movie', label: 'Movies' },
  { value: 'tv', label: 'TV' },
];
const SORT_OPTIONS = [
  { value: 'recent', label: 'Recently added' },
  { value: 'oldest', label: 'Oldest added' },
  { value: 'az', label: 'A–Z' },
];

function addedAtMs(item) {
  if (item?.addedAt?.toDate) return item.addedAt.toDate().getTime();
  if (item?.addedAt?.seconds) return item.addedAt.seconds * 1000;
  return 0;
}

// Full-screen "See all" destination for a profile's watchlist, shared by
// both your own Profile tab and anyone else's PublicProfile.
//
// Selection mode (own watchlist only): long-press a poster to start
// selecting, tap more to add, then use the top-right menu to send the
// picks to a friend, share them as a link, or clear them out of the
// watchlist in one go. A back arrow top-left backs out without changing
// anything. route.params.initialSelectedId lets the ProfileScreen preview
// row hand off a long-press straight into selection mode here.
export default function WatchlistGridScreen({ navigation, route }) {
  const colors = useThemeColors();
  const targetId = route?.params?.userId || auth.currentUser?.uid;
  const userName = route?.params?.userName;
  const isSelf = targetId === auth.currentUser?.uid;

  const [items, setItems] = useState([]);
  // Genre/media-type aren't stored on the watchlist doc itself, joined in
  // from the (already-cached) content collection, same pattern
  // services/imdbImport.js already uses for its own content lookups.
  const [contentById, setContentById] = useState(new Map());
  const [loading, setLoading] = useState(true);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedGenres, setSelectedGenres] = useState([]);
  const [mediaType, setMediaType] = useState('all');
  const [sortBy, setSortBy] = useState('recent');

  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [menuVisible, setMenuVisible] = useState(false);
  const [attachVisible, setAttachVisible] = useState(false);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    Promise.all([getWatchlist(targetId), getAllContent()]).then(([w, all]) => {
      setItems(w);
      setContentById(new Map(all.map((c) => [c.id, c])));
      setLoading(false);
    });
  }, [targetId]);

  // Handoff from the ProfileScreen preview row's long-press.
  useEffect(() => {
    const initialId = route?.params?.initialSelectedId;
    if (!initialId || !isSelf) return;
    navigation.setParams({ initialSelectedId: undefined });
    setSelectMode(true);
    setSelectedIds(new Set([initialId]));
  }, [route?.params?.initialSelectedId, isSelf]);

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  const toggleSelect = (contentId) => {
    Haptics.selectionAsync();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(contentId)) next.delete(contentId); else next.add(contentId);
      return next;
    });
  };

  const startSelecting = (contentId) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setSelectMode(true);
    setSelectedIds(new Set([contentId]));
  };

  const selectedItems = useMemo(
    () => items.filter((item) => selectedIds.has(item.contentId)),
    [items, selectedIds]
  );

  const handleShareLink = () => {
    setMenuVisible(false);
    if (selectedItems.length === 0) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const lines = selectedItems.map((item) => `${item.contentName}: ${buildContentLink(item.contentId)}`);
    const message = selectedItems.length === 1 ? lines[0] : `Check these out on Cinewood:\n${lines.join('\n')}`;
    Share.share({ message }).catch(() => {});
  };

  const handleSendToChat = () => {
    setMenuVisible(false);
    if (selectedItems.length === 0) return;
    setAttachVisible(true);
  };

  const handleRemove = () => {
    setMenuVisible(false);
    if (selectedItems.length === 0) return;
    const count = selectedItems.length;
    Alert.alert(
      count === 1 ? 'Remove this title?' : `Remove ${count} titles?`,
      "They'll come off your watchlist. This can't be undone.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            setRemoving(true);
            const ids = Array.from(selectedIds);
            try {
              await Promise.all(ids.map((id) => removeFromWatchlist(targetId, id)));
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              setItems((prev) => prev.filter((item) => !selectedIds.has(item.contentId)));
              exitSelectMode();
            } catch (err) {
              Alert.alert("Couldn't remove those", err.message);
            } finally {
              setRemoving(false);
            }
          },
        },
      ]
    );
  };

  useLayoutEffect(() => {
    if (selectMode) {
      // No custom headerLeft here, the default back button already shown
      // on this screen (see the "two arrows" fix note below) covers "I
      // changed my mind" well enough on its own, one tap and selection is
      // gone either way.
      navigation.setOptions({
        headerTitle: () => (
          <Text style={{ ...TYPOGRAPHY.titleSmall, color: colors.text }}>
            {selectedIds.size} selected
          </Text>
        ),
        headerRight: () => (
          <TouchableOpacity
            onPress={() => setMenuVisible(true)}
            disabled={selectedIds.size === 0 || removing}
            style={{ padding: 6, opacity: selectedIds.size === 0 ? 0.4 : 1 }}
          >
            <MoreVertical size={20} color={colors.text} />
          </TouchableOpacity>
        ),
      });
      return;
    }
    navigation.setOptions({
      title: isSelf ? 'Your watchlist' : `${userName || 'Their'} watchlist`,
      headerLeft: undefined,
      headerRight: undefined,
    });
  }, [navigation, isSelf, userName, selectMode, selectedIds, removing, colors]);

  const genreOptions = useMemo(() => {
    const set = new Set();
    items.forEach((item) => (contentById.get(item.contentId)?.genres || []).forEach((g) => set.add(g)));
    return Array.from(set).sort().map((g) => ({ value: g, label: g }));
  }, [items, contentById]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = items.filter((item) => {
      if (q && !item.contentName?.toLowerCase().includes(q)) return false;
      const content = contentById.get(item.contentId);
      if (mediaType !== 'all' && (content?.mediaType || 'movie') !== mediaType) return false;
      if (selectedGenres.length > 0) {
        const genres = content?.genres || [];
        if (!selectedGenres.some((g) => genres.includes(g))) return false;
      }
      return true;
    });

    list = [...list].sort((a, b) => {
      if (sortBy === 'recent') return addedAtMs(b) - addedAtMs(a);
      if (sortBy === 'oldest') return addedAtMs(a) - addedAtMs(b);
      if (sortBy === 'az') return (a.contentName || '').localeCompare(b.contentName || '');
      return 0;
    });
    return list;
  }, [items, contentById, query, mediaType, selectedGenres, sortBy]);

  const activeFilterCount = (selectedGenres.length > 0 ? 1 : 0) + (mediaType !== 'all' ? 1 : 0);

  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <PosterGridSkeleton padding={SCREEN_PADDING} gap={GRID_GAP} />
      </View>
    );
  }

  const ListHeader = (
    <View style={{ marginBottom: 4 }}>
      <LibrarySearchBar value={query} onChange={setQuery} placeholder="Search your watchlist" />
      <TouchableOpacity
        onPress={() => setFiltersOpen((v) => !v)}
        activeOpacity={0.8}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: filtersOpen ? 12 : 16 }}
      >
        <SlidersHorizontal size={14} color={colors.primary} />
        <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.primary }}>
          Filters & sort{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
        </Text>
        {filtersOpen ? <ChevronUp size={14} color={colors.primary} /> : <ChevronDown size={14} color={colors.primary} />}
      </TouchableOpacity>

      {filtersOpen && (
        <View style={{ marginBottom: 12 }}>
          <FilterGroup label="Sort by">
            <FilterChipRow options={SORT_OPTIONS} selected={sortBy} onChange={setSortBy} />
          </FilterGroup>
          <FilterGroup label="Type">
            <FilterChipRow options={TYPE_OPTIONS} selected={mediaType} onChange={setMediaType} />
          </FilterGroup>
          {genreOptions.length > 0 && (
            <FilterGroup label="Genre">
              <FilterChipRow options={genreOptions} selected={selectedGenres} onChange={setSelectedGenres} multi />
            </FilterGroup>
          )}
        </View>
      )}
    </View>
  );

  return (
    <View className="flex-1" style={{ backgroundColor: colors.bg }}>
      <Reanimated.View entering={FadeIn.duration(220)} style={{ flex: 1 }}>
      <FlatList
        data={filtered.slice(0, visibleCount)}
        keyExtractor={(item) => item.contentId}
        numColumns={GRID_COLUMNS}
        columnWrapperStyle={{ gap: GRID_GAP }}
        contentContainerStyle={{ padding: SCREEN_PADDING, gap: GRID_GAP }}
        ListHeaderComponent={ListHeader}
        removeClippedSubviews
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        windowSize={7}
        onEndReachedThreshold={0.5}
        onEndReached={() => setVisibleCount((c) => Math.min(c + PAGE_SIZE, filtered.length))}
        ListFooterComponent={visibleCount < filtered.length ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: 12 }} />
        ) : null}
        renderItem={({ item }) => {
          const isSelected = selectedIds.has(item.contentId);
          return (
          <MorphSource
            style={{ width: POSTER_WIDTH, marginBottom: 12 }}
            box={{ x: 0, y: 0, w: POSTER_WIDTH, h: POSTER_WIDTH * 1.5 }}
            radius={10}
            poster={item.thumbnailUrl}
          >
          {(open, quick) => (
          <TouchableOpacity
            style={{ width: POSTER_WIDTH }}
            activeOpacity={0.85}
            onLongPress={() => {
              if (!isSelf) { quick({ contentId: item.contentId, name: item.contentName, posterUrl: item.thumbnailUrl }); return; }
              if (!selectMode) startSelecting(item.contentId);
            }}
            delayLongPress={320}
            onPress={() => {
              if (selectMode) { toggleSelect(item.contentId); return; }
              goDetail(open, navigation, item.contentId);
            }}
            accessibilityRole="button"
            accessibilityLabel={item.contentName}
          >
            <View>
              {item.thumbnailUrl ? (
                <Image
                  source={{ uri: item.thumbnailUrl }}
                  style={{ width: POSTER_WIDTH, height: POSTER_WIDTH * 1.5, borderRadius: 10, backgroundColor: colors.surface, opacity: selectMode && !isSelected ? 0.55 : 1 }}
                  contentFit="cover"
                  transition={150}
                  cachePolicy="memory-disk"
                />
              ) : (
                <View
                  className="items-center justify-center"
                  style={{ width: POSTER_WIDTH, height: POSTER_WIDTH * 1.5, borderRadius: 10, backgroundColor: colors.surface, opacity: selectMode && !isSelected ? 0.55 : 1 }}
                >
                  <Film size={22} color={colors.textSecondary} />
                </View>
              )}
              {selectMode && (
                <View style={{ position: 'absolute', top: 6, right: 6, borderRadius: 999, overflow: 'hidden' }}>
                  <BlurView intensity={30} tint="dark" style={{ padding: 2 }}>
                    {isSelected
                      ? <CheckCircle2 size={20} color={colors.primary} fill={colors.bg} />
                      : <Circle size={20} color="#fff" />}
                  </BlurView>
                </View>
              )}
            </View>
            <Text style={{ color: colors.text, ...TYPOGRAPHY.overline, marginTop: 4 }} numberOfLines={1}>
              {item.contentName}
            </Text>
          </TouchableOpacity>
          )}
          </MorphSource>
          );
        }}
        ListEmptyComponent={
          <View style={{ alignItems: 'center', paddingTop: 24 }}>
            <Buttercup size={64} pose="sleepy" />
            <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, paddingTop: 8 }}>
              {items.length === 0
                ? (isSelf ? 'Your watchlist is empty.' : 'Nothing on their watchlist yet.')
                : 'Nothing matches those filters.'}
            </Text>
            {isSelf && items.length === 0 && (
              <TouchableOpacity
                onPress={() => navigation.navigate('Home', { screen: 'TMDbSearch' })}
                activeOpacity={0.85}
                style={{ marginTop: 16, backgroundColor: colors.primary, borderRadius: 14, paddingVertical: 11, paddingHorizontal: 20 }}
              >
                <Text style={{ color: '#fff', ...TYPOGRAPHY.captionBold }}>Find something to watch</Text>
              </TouchableOpacity>
            )}
          </View>
        }
      />
      </Reanimated.View>

      <SelectionMenu
        visible={menuVisible}
        onClose={() => setMenuVisible(false)}
        onSendToChat={handleSendToChat}
        onShareLink={handleShareLink}
        onRemove={handleRemove}
        colors={colors}
      />

      <AttachToChatModal
        visible={attachVisible}
        onClose={() => setAttachVisible(false)}
        navigation={navigation}
        sender={auth.currentUser}
        content={selectedItems.map((item) => ({
          contentId: item.contentId,
          name: item.contentName,
          thumbnailUrl: item.thumbnailUrl || null,
          year: contentById.get(item.contentId)?.year || null,
          genres: contentById.get(item.contentId)?.genres || [],
          mediaType: contentById.get(item.contentId)?.mediaType || null,
        }))}
      />
    </View>
  );
}

// Dropdown from the top-right "..." in selection mode: Send to chat,
// Share link, Remove from watchlist. Same floating-box pattern as
// ChatScreen's own header menu.
export function SelectionMenu({ visible, onClose, onSendToChat, onShareLink, onRemove, colors, removeLabel = 'Remove from watchlist' }) {
  if (!visible) return null;
  return (
    <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
      <TouchableOpacity
        style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.3)' }}
        activeOpacity={1}
        onPress={onClose}
      >
        <View
          style={[
            {
              position: 'absolute', top: 56, right: 16, minWidth: 210,
              borderRadius: RADIUS.md, borderWidth: 1,
              paddingVertical: SPACING.xs,
              backgroundColor: colors.surface, borderColor: colors.surface,
            },
            shadow(colors, 'float'),
          ]}
        >
          <TouchableOpacity
            style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingHorizontal: SPACING.base, paddingVertical: 10 }}
            onPress={onSendToChat}
          >
            <MessageCircle size={17} color={colors.primary} />
            <Text style={{ ...TYPOGRAPHY.bodySmallBold, color: colors.text }}>Send to chat</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingHorizontal: SPACING.base, paddingVertical: 10 }}
            onPress={onShareLink}
          >
            <Link2 size={17} color={colors.primary} />
            <Text style={{ ...TYPOGRAPHY.bodySmallBold, color: colors.text }}>Share link</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingHorizontal: SPACING.base, paddingVertical: 10 }}
            onPress={onRemove}
          >
            <Trash2 size={17} color={colors.lost} />
            <Text style={{ ...TYPOGRAPHY.bodySmallBold, color: colors.lost }}>{removeLabel}</Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    </View>
  );
}
