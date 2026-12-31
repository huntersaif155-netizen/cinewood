import Reanimated, { FadeIn } from 'react-native-reanimated';
import PosterGridSkeleton from '../components/PosterGridSkeleton';
import React, { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, Dimensions, ActivityIndicator, Alert, Share } from 'react-native';
import { Image } from 'expo-image';
import { MorphSource, goDetail } from '../components/CardMorph';
import { Film, SlidersHorizontal, ChevronDown, ChevronUp, CheckCircle2, Circle, MoreVertical } from 'lucide-react-native';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { auth } from '../services/firebase';
import { getUserRatings, deleteRating } from '../services/db';
import { recordRatingRemoved, evaluateBadgeProgress } from '../services/badges';
import * as Haptics from 'expo-haptics';
import { buildContentLink } from '../services/deepLinking';
import AttachToChatModal from './ContentDetailScreen/AttachToChatModal';
import { SelectionMenu } from './WatchlistGridScreen';
import RatingBadge from '../components/RatingBadge';
import { isPartialRating, seasonProgress } from '../services/seasonRatings';
import Buttercup from '../components/Buttercup';
import LibrarySearchBar from '../components/LibrarySearchBar';
import { FilterChipRow, FilterGroup } from '../components/FilterChipRow';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const GRID_GAP = 10;
const GRID_COLUMNS = 3;
const SCREEN_PADDING = 20;
const POSTER_WIDTH = (SCREEN_WIDTH - SCREEN_PADDING * 2 - GRID_GAP * (GRID_COLUMNS - 1)) / GRID_COLUMNS;
// How many tiles we hand FlatList at a time. The Firestore read itself is
// already scoped to just this one user (bounded, cheap), this is purely
// about not asking FlatList to build/diff a 300-item grid in one shot for
// someone with a big rating history.
const PAGE_SIZE = 30;

const TYPE_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'movie', label: 'Movies' },
  { value: 'tv', label: 'TV' },
];
const RATING_OPTIONS = [
  { value: 'all', label: 'Any rating' },
  { value: '9', label: '9-10' },
  { value: '7', label: '7-8' },
  { value: '5', label: '5-6' },
  { value: '0', label: '≤4' },
];
const SORT_OPTIONS = [
  { value: 'recent', label: 'Recently rated' },
  { value: 'highest', label: 'Highest rated' },
  { value: 'lowest', label: 'Lowest rated' },
  { value: 'az', label: 'A–Z' },
];

// Thin outline for shows that are only partly rated (some seasons still
// unrated). Fully rated titles keep the plain look.
const PARTIAL_BORDER_COLOR = '#F59E0B';
const PARTIAL_BORDER_WIDTH = 1.5;

function matchesRatingBucket(stars, bucket) {
  if (bucket === 'all') return true;
  if (bucket === '9') return stars >= 9;
  if (bucket === '7') return stars >= 7 && stars <= 8;
  if (bucket === '5') return stars >= 5 && stars <= 6;
  if (bucket === '0') return stars <= 4;
  return true;
}

function ratingCreatedMs(rating) {
  if (rating?.createdAt?.toDate) return rating.createdAt.toDate().getTime();
  if (rating?.createdAt?.seconds) return rating.createdAt.seconds * 1000;
  return 0;
}

// Full-screen "See all" destination for a profile's ratings grid, shared by
// both your own Profile tab and anyone else's PublicProfile.
export default function RatingsGridScreen({ navigation, route }) {
  const colors = useThemeColors();
  const targetId = route?.params?.userId || auth.currentUser?.uid;
  const userName = route?.params?.userName;
  const isSelf = targetId === auth.currentUser?.uid;

  const [ratings, setRatings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedGenres, setSelectedGenres] = useState([]);
  const [mediaType, setMediaType] = useState('all');
  const [ratingBucket, setRatingBucket] = useState('all');
  const [sortBy, setSortBy] = useState('recent');

  // Selection mode (own ratings only): long-press to start, tap to add more.
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [removing, setRemoving] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [menuVisible, setMenuVisible] = useState(false);
  const [attachVisible, setAttachVisible] = useState(false);

  // Handoff from the ProfileScreen preview row's long-press.
  useEffect(() => {
    const initialId = route?.params?.initialSelectedId;
    if (!initialId || !isSelf) return;
    navigation.setParams({ initialSelectedId: undefined });
    setSelectMode(true);
    setSelectedIds(new Set([initialId]));
  }, [route?.params?.initialSelectedId, isSelf]);

  const startSelecting = (id) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setSelectMode(true);
    setSelectedIds(new Set([id]));
  };

  const selectedItems = useMemo(
    () => ratings.filter((r) => selectedIds.has(r.content.id)),
    [ratings, selectedIds]
  );

  const handleShareLink = () => {
    setMenuVisible(false);
    if (selectedItems.length === 0) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const lines = selectedItems.map(({ content }) => `${content.name}: ${buildContentLink(content.id)}`);
    const message = lines.length === 1 ? lines[0] : `Check these out on Cinewood:\n${lines.join('\n')}`;
    Share.share({ message }).catch(() => {});
  };

  const handleSendToChat = () => {
    setMenuVisible(false);
    if (selectedItems.length > 0) setAttachVisible(true);
  };

  const toggleSelect = (id) => {
    if (removing) return;
    Haptics.selectionAsync();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const removeSelected = async () => {
    setRemoving(true);
    const targets = ratings.filter((r) => selectedIds.has(r.content.id));
    const removed = new Set();
    let stats = null;
    try {
      // One at a time so the average and XP updates don't collide.
      for (const { content, rating } of targets) {
        await deleteRating(content.id, rating.id);
        removed.add(content.id);
        stats = (await recordRatingRemoved(targetId, {
          badgeMeta: rating.badgeMeta, contentId: content.id, rating, content,
        }).catch(() => null)) || stats;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      Alert.alert("Couldn't remove all of those", err.message);
    } finally {
      setRatings((prev) => prev.filter((r) => !removed.has(r.content.id)));
      setSelectedIds((prev) => new Set([...prev].filter((id) => !removed.has(id))));
      if (removed.size === targets.length) setSelectMode(false);
      setRemoving(false);
      if (stats) evaluateBadgeProgress(targetId, stats).catch(() => {});
    }
  };

  const confirmRemove = () => {
    setMenuVisible(false);
    if (selectedIds.size === 0) return;
    const count = selectedIds.size;
    Alert.alert(
      count === 1 ? 'Remove this rating?' : `Remove ${count} ratings?`,
      "Your reviews and their comments go too. This can't be undone.",
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: removeSelected },
      ]
    );
  };

  useEffect(() => {
    getUserRatings(targetId, { viewerId: auth.currentUser?.uid }).then((r) => {
      setRatings(r);
      setLoading(false);
    });
  }, [targetId]);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: selectMode ? `${selectedIds.size} selected` : isSelf ? 'Your ratings' : `${userName || 'Their'} ratings`,
      headerRight: selectMode
        ? () => (removing
          ? <ActivityIndicator color={colors.primary} />
          : (
            <TouchableOpacity
              onPress={() => setMenuVisible(true)}
              disabled={selectedIds.size === 0}
              style={{ padding: 6, opacity: selectedIds.size === 0 ? 0.4 : 1 }}
              accessibilityLabel="Selection options"
            >
              <MoreVertical size={20} color={colors.text} />
            </TouchableOpacity>
          ))
        : undefined,
    });
  }, [navigation, isSelf, userName, selectMode, selectedIds, removing, ratings, colors]);

  const genreOptions = useMemo(() => {
    const set = new Set();
    ratings.forEach((r) => (r.content?.genres || []).forEach((g) => set.add(g)));
    return Array.from(set).sort().map((g) => ({ value: g, label: g }));
  }, [ratings]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = ratings.filter((r) => {
      if (q && !r.content?.name?.toLowerCase().includes(q)) return false;
      if (mediaType !== 'all' && (r.content?.mediaType || 'movie') !== mediaType) return false;
      if (!matchesRatingBucket(r.rating?.stars || 0, ratingBucket)) return false;
      if (selectedGenres.length > 0) {
        const genres = r.content?.genres || [];
        if (!selectedGenres.some((g) => genres.includes(g))) return false;
      }
      return true;
    });

    list = [...list].sort((a, b) => {
      if (sortBy === 'highest') return (b.rating?.stars || 0) - (a.rating?.stars || 0);
      if (sortBy === 'lowest') return (a.rating?.stars || 0) - (b.rating?.stars || 0);
      if (sortBy === 'recent') return ratingCreatedMs(b.rating) - ratingCreatedMs(a.rating);
      if (sortBy === 'az') return (a.content?.name || '').localeCompare(b.content?.name || '');
      return 0;
    });
    return list;
  }, [ratings, query, mediaType, ratingBucket, selectedGenres, sortBy]);

  const activeFilterCount = (selectedGenres.length > 0 ? 1 : 0) + (mediaType !== 'all' ? 1 : 0) + (ratingBucket !== 'all' ? 1 : 0);

  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <PosterGridSkeleton padding={SCREEN_PADDING} gap={GRID_GAP} />
      </View>
    );
  }

  const ListHeader = (
    <View style={{ marginBottom: 4 }}>
      <LibrarySearchBar value={query} onChange={setQuery} placeholder="Search your ratings" />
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
          <FilterGroup label="Rating">
            <FilterChipRow options={RATING_OPTIONS} selected={ratingBucket} onChange={setRatingBucket} />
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
        keyExtractor={(item) => item.content.id}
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
        renderItem={({ item }) => (
          <MorphSource
            style={{ width: POSTER_WIDTH, marginBottom: 12 }}
            box={{ x: 0, y: 0, w: POSTER_WIDTH, h: POSTER_WIDTH * 1.5 }}
            radius={10}
            poster={item.content.thumbnailUrl}
            decor={(
              <View style={{ position: 'absolute', top: 4, right: 4 }}>
                <RatingBadge rating={item.rating.stars} size="sm" />
              </View>
            )}
          >
          {(open, quick) => (
          <TouchableOpacity
            style={{ width: POSTER_WIDTH, opacity: selectMode && !selectedIds.has(item.content.id) ? 0.55 : 1 }}
            activeOpacity={0.85}
            onLongPress={() => (isSelf ? !selectMode && startSelecting(item.content.id) : quick({ contentId: item.content.id, name: item.content.name, posterUrl: item.content.thumbnailUrl, mediaType: item.content.mediaType, year: item.content.year, genres: item.content.genres }))}
        delayLongPress={320}
        onPress={() => (selectMode ? toggleSelect(item.content.id) : goDetail(open, navigation, item.content.id))}
            accessibilityRole="button"
            accessibilityLabel={`${item.content.name}, rated ${item.rating.stars} out of 10${isPartialRating(item.rating) ? `, ${seasonProgress(item.rating)?.rated} of ${seasonProgress(item.rating)?.total} seasons rated` : ''}`}
          >
            {item.content.thumbnailUrl ? (
              <Image
                source={{ uri: item.content.thumbnailUrl }}
                style={[
                  { width: POSTER_WIDTH, height: POSTER_WIDTH * 1.5, borderRadius: 10, backgroundColor: colors.surface },
                  isPartialRating(item.rating) && { borderWidth: PARTIAL_BORDER_WIDTH, borderColor: PARTIAL_BORDER_COLOR },
                ]}
                contentFit="cover"
                transition={150}
                cachePolicy="memory-disk"
              />
            ) : (
              <View
                className="items-center justify-center"
                style={{ width: POSTER_WIDTH, height: POSTER_WIDTH * 1.5, borderRadius: 10, backgroundColor: colors.surface }}
              >
                <Film size={22} color={colors.textSecondary} />
              </View>
            )}
            <View className="absolute top-1 right-1">
              <RatingBadge rating={item.rating.stars} size="sm" />
            </View>
            {selectMode && (
              <View style={{ position: 'absolute', top: 4, left: 4, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.55)', padding: 2 }}>
                {selectedIds.has(item.content.id)
                  ? <CheckCircle2 size={20} color={colors.primary} fill={colors.bg} />
                  : <Circle size={20} color="#fff" />}
              </View>
            )}
            {isPartialRating(item.rating) && seasonProgress(item.rating) && (
              <View
                style={{
                  position: 'absolute', left: 4, top: POSTER_WIDTH * 1.5 - 22, paddingHorizontal: 6, height: 17,
                  borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.65)',
                }}
              >
                <Text style={{ color: PARTIAL_BORDER_COLOR, fontFamily: 'Nunito-Bold', fontSize: 10 }}>
                  {seasonProgress(item.rating).rated}/{seasonProgress(item.rating).total}
                </Text>
              </View>
            )}
            <Text style={{ color: colors.text, ...TYPOGRAPHY.overline, marginTop: 4 }} numberOfLines={1}>
              {item.content.name}
            </Text>
          </TouchableOpacity>
          )}
          </MorphSource>
        )}
        ListEmptyComponent={
          <View style={{ alignItems: 'center', paddingTop: 24 }}>
            <Buttercup size={64} pose="sleepy" />
            <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, paddingTop: 8 }}>
              {ratings.length === 0
                ? (isSelf ? "You haven't rated anything yet." : 'Nothing rated yet.')
                : "Nothing matches those filters."}
            </Text>
            {isSelf && ratings.length === 0 && (
              <TouchableOpacity
                onPress={() => navigation.navigate('Home', { screen: 'TMDbSearch' })}
                activeOpacity={0.85}
                style={{ marginTop: 16, backgroundColor: colors.primary, borderRadius: 14, paddingVertical: 11, paddingHorizontal: 20 }}
              >
                <Text style={{ color: '#fff', ...TYPOGRAPHY.captionBold }}>Rate your first movie</Text>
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
        onRemove={confirmRemove}
        removeLabel="Remove rating"
        colors={colors}
      />

      <AttachToChatModal
        visible={attachVisible}
        onClose={() => setAttachVisible(false)}
        navigation={navigation}
        sender={auth.currentUser}
        content={selectedItems.map(({ content }) => ({
          contentId: content.id,
          name: content.name,
          thumbnailUrl: content.thumbnailUrl || null,
          year: content.year || null,
          genres: content.genres || [],
          mediaType: content.mediaType || null,
        }))}
      />
    </View>
  );
}
