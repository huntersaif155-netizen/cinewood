import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, Dimensions, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { MorphSource, goDetail } from '../components/CardMorph';
import { Film, SlidersHorizontal, ChevronDown, ChevronUp } from 'lucide-react-native';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { auth } from '../services/firebase';
import { getWatchlist, getAllContent } from '../services/db';
import Buttercup from '../components/Buttercup';
import LibrarySearchBar from '../components/LibrarySearchBar';
import { FilterChipRow, FilterGroup } from '../components/FilterChipRow';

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

  useEffect(() => {
    Promise.all([getWatchlist(targetId), getAllContent()]).then(([w, all]) => {
      setItems(w);
      setContentById(new Map(all.map((c) => [c.id, c])));
      setLoading(false);
    });
  }, [targetId]);

  useEffect(() => {
    navigation.setOptions({ title: isSelf ? 'Your watchlist' : `${userName || 'Their'} watchlist` });
  }, [navigation, isSelf, userName]);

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
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', padding: SCREEN_PADDING, gap: GRID_GAP }}>
          {Array.from({ length: 12 }).map((_, i) => (
            <View
              key={i}
              style={{ width: POSTER_WIDTH, height: POSTER_WIDTH * 1.5, borderRadius: 10, backgroundColor: colors.surface }}
            />
          ))}
        </View>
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
        renderItem={({ item }) => (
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
            onLongPress={() => quick({ contentId: item.contentId, name: item.contentName, posterUrl: item.thumbnailUrl })}
        delayLongPress={320}
        onPress={() => goDetail(open, navigation, item.contentId)}
            accessibilityRole="button"
            accessibilityLabel={item.contentName}
          >
            {item.thumbnailUrl ? (
              <Image
                source={{ uri: item.thumbnailUrl }}
                style={{ width: POSTER_WIDTH, height: POSTER_WIDTH * 1.5, borderRadius: 10, backgroundColor: colors.surface }}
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
            <Text style={{ color: colors.text, ...TYPOGRAPHY.overline, marginTop: 4 }} numberOfLines={1}>
              {item.contentName}
            </Text>
          </TouchableOpacity>
          )}
          </MorphSource>
        )}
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
    </View>
  );
}
