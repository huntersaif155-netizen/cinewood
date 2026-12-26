import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, Dimensions, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { MorphSource, goDetail } from '../components/CardMorph';
import { Film, SlidersHorizontal, ChevronDown, ChevronUp } from 'lucide-react-native';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { auth } from '../services/firebase';
import { getUserRatings } from '../services/db';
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

  useEffect(() => {
    getUserRatings(targetId, { viewerId: auth.currentUser?.uid }).then((r) => {
      setRatings(r);
      setLoading(false);
    });
  }, [targetId]);

  useEffect(() => {
    navigation.setOptions({ title: isSelf ? 'Your ratings' : `${userName || 'Their'} ratings` });
  }, [navigation, isSelf, userName]);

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
            style={{ width: POSTER_WIDTH }}
            activeOpacity={0.85}
            onLongPress={() => quick({ contentId: item.content.id, name: item.content.name, posterUrl: item.content.thumbnailUrl, mediaType: item.content.mediaType, year: item.content.year, genres: item.content.genres })}
        delayLongPress={320}
        onPress={() => goDetail(open, navigation, item.content.id)}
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
    </View>
  );
}
