import React, { useState, useEffect } from 'react';
import { View, Text, FlatList, TouchableOpacity, TextInput, StyleSheet, ActivityIndicator, Modal, ScrollView, Alert } from 'react-native';
import { Image } from 'expo-image';
import { Film, Star, SlidersHorizontal, X, Check } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, RADIUS, SPACING } from '../theme/tokens';
import Buttercup from '../components/Buttercup';
import { MorphSource } from '../components/CardMorph';
import { getCombinedQuickList, getCombinedPairedList, getCombinedDiscover, ALL_GENRES, SORT_OPTIONS } from '../services/tmdb';
import { getContentByTmdbId, ensureContentDoc, logActivity } from '../services/db';
import { getCinetuneSettings, filterBlockedGenres } from '../services/cinetune';
import { auth } from '../services/firebase';
import { useIsScreenFocused } from '../hooks/useIsScreenFocused';

function ResultCard({ item, onPress, loading, colors }) {
  return (
    <MorphSource style={styles.card} radius={RADIUS.sm} poster={item.posterUrl} nativeImage>
    {(open, quick) => (
    <TouchableOpacity style={{ width: '100%' }} activeOpacity={0.85} disabled={loading} onLongPress={() => quick(item)}
        delayLongPress={320}
        onPress={() => onPress(open)}>
      {item.posterUrl ? (
        <Image source={{ uri: item.posterUrl }} style={[styles.poster, { backgroundColor: colors.surface }]} />
      ) : (
        <View style={[styles.poster, styles.posterPlaceholder, { backgroundColor: colors.surface }]}>
          <Film size={26} color={colors.textSecondary} />
        </View>
      )}
      {loading && (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator color="#fff" size="small" />
        </View>
      )}
      <View style={styles.typeBadge}>
        <Text style={styles.typeBadgeText}>{item.mediaType === 'tv' ? 'TV' : 'Movie'}</Text>
      </View>
      {item.tmdbRating != null && (
        <View style={styles.ratingPill}>
          <Star size={10} color="#01b4e4" fill="#01b4e4" />
          <Text style={styles.ratingPillText}>{item.tmdbRating}</Text>
        </View>
      )}
      <Text style={[styles.cardTitle, { color: colors.text }]} numberOfLines={2}>{item.name}</Text>
      <Text style={[styles.cardYear, { color: colors.textSecondary }]}>{item.year || ''}</Text>
    </TouchableOpacity>
    )}
    </MorphSource>
  );
}

// Full-page, scrollable single-category browse, reached from Explore's
// "See All" on a carousel, or from applying advanced filters.
export default function ExploreCategoryScreen({ navigation, route }) {
  const colors = useThemeColors();
  const { filterKey, pairedKeys, customFilters } = route.params || {};

  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [selectId, setSelectId] = useState(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [filtersVisible, setFiltersVisible] = useState(false);
  const [selectedGenres, setSelectedGenres] = useState(customFilters?.genres || []);
  const [year, setYear] = useState(customFilters?.year ? String(customFilters.year) : '');
  const [minRating, setMinRating] = useState(customFilters?.minRating ? String(customFilters.minRating) : '');
  const [language, setLanguage] = useState(customFilters?.language || '');
  const [sortBy, setSortBy] = useState(customFilters?.sortBy || 'popularity.desc');
  const [usingCustomFilters, setUsingCustomFilters] = useState(!!customFilters);
  // Set when arriving from a tapped tag (a TMDb keyword) on a content page.
  // Kept out of the manual Filters sheet (which has no keyword picker) and
  // cleared the moment someone applies filters from that sheet, since a
  // manual genre/year/rating pick supersedes "browse by this exact tag".
  const [keywordId, setKeywordId] = useState(customFilters?.keywordId || null);

  const fetchList = (page) => {
    if (customFilters) return getCombinedDiscover(customFilters, page);
    if (pairedKeys) return getCombinedPairedList(pairedKeys.movieKey, pairedKeys.tvKey, page);
    return getCombinedQuickList(filterKey, page);
  };

  // Cinetune's blocked genres (services/cinetune.js), read once, applied
  // to every fetch below via filterBlockedGenres. A ref because loadMore/
  // runDiscover are plain closures created once per render, same reason
  // ExploreScreen keeps its own copy in a ref.
  const blockedGenreIdsRef = React.useRef([]);
  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    getCinetuneSettings(uid).then((s) => {
      blockedGenreIdsRef.current = s.blockedGenreIds || [];
      if (blockedGenreIdsRef.current.length) {
        setResults((prev) => filterBlockedGenres(prev, blockedGenreIdsRef.current));
      }
    }).catch(() => {});
  }, []);

  const loadInitial = async () => {
    setLoading(true);
    try {
      const res = await fetchList(1);
      setResults(filterBlockedGenres(res.results, blockedGenreIdsRef.current));
      setTotalPages(res.totalPages);
      setPage(1);
    } catch (err) {
      Alert.alert('Failed to load', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadInitial(); }, []);

  const runDiscover = async () => {
    setFiltersVisible(false);
    setLoading(true);
    setUsingCustomFilters(true);
    setKeywordId(null);
    const params = {
      genres: selectedGenres,
      year: year ? Number(year) : undefined,
      minRating: minRating ? Number(minRating) : undefined,
      sortBy, language: language || undefined,
    };
    try {
      const res = await getCombinedDiscover(params, 1);
      setResults(filterBlockedGenres(res.results, blockedGenreIdsRef.current));
      setTotalPages(res.totalPages);
      setPage(1);
    } catch (err) {
      Alert.alert('Filter failed', err.message);
    } finally {
      setLoading(false);
    }
  };

  const loadMore = async () => {
    if (loadingMore || page >= totalPages) return;
    setLoadingMore(true);
    try {
      const nextPage = page + 1;
      const res = usingCustomFilters
        ? await getCombinedDiscover({
            genres: selectedGenres,
            year: year ? Number(year) : undefined,
            minRating: minRating ? Number(minRating) : undefined,
            sortBy, language: language || undefined,
            keywordId: keywordId || undefined,
          }, nextPage)
        : await fetchList(nextPage);
      setResults((prev) => [...prev, ...filterBlockedGenres(res.results, blockedGenreIdsRef.current)]);
      setPage(nextPage);
    } finally {
      setLoadingMore(false);
    }
  };

  const toggleGenre = (id) => {
    setSelectedGenres((prev) => (prev.includes(id) ? prev.filter((g) => g !== id) : [...prev, id]));
  };

  const isFocused = useIsScreenFocused();

  const handleSelect = async (item, open) => {
    setSelectId(item.tmdbId);
    // Resolves to the function that performs the navigation (or null on
    // failure). With `open` (card-morph), this runs in parallel with the animation.
    const work = async () => {
      try {
        const user = auth.currentUser;
        const ref = await ensureContentDoc({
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
        if (ref._created) {
          await logActivity({
            type: 'added_content', userId: user?.uid, userName: user?.displayName || 'Someone',
            contentId: ref.id, contentName: item.name,
          });
        }
        return () => {
          if (isFocused.current) navigation.navigate('ContentDetail', { contentId: ref.id, morph: !!open });
        };
      } catch (err) {
        Alert.alert('Failed to add', err.message);
        return null;
      } finally {
        setSelectId(null);
      }
    };
    if (open) open(work);
    else { const go = await work(); if (go) go(); }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={styles.topRow}>
        <TouchableOpacity
          style={[
            styles.filterBtn,
            { backgroundColor: colors.surface, borderColor: colors.surface },
            usingCustomFilters && { backgroundColor: colors.primary, borderColor: colors.primary },
          ]}
          onPress={() => { Haptics.selectionAsync(); setFiltersVisible(true); }}
        >
          <SlidersHorizontal size={18} color={usingCustomFilters ? '#fff' : colors.primary} />
          <Text style={[styles.filterBtnText, { color: usingCustomFilters ? '#fff' : colors.primary }]}>Filters</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.centerLoading}>
          <ActivityIndicator color={colors.primary} size="large" />
        </View>
      ) : (
        <FlatList
          data={results}
          keyExtractor={(item, i) => `${item.mediaType}-${item.tmdbId}-${i}`}
          numColumns={3}
          columnWrapperStyle={{ gap: SPACING.sm }}
          contentContainerStyle={{ padding: SPACING.lg, gap: SPACING.sm, paddingBottom: 60 }}
          renderItem={({ item }) => (
            <ResultCard item={item} loading={selectId === item.tmdbId} onPress={(open) => handleSelect(item, open)} colors={colors} />
          )}
          onEndReached={loadMore}
          onEndReachedThreshold={0.5}
          ListFooterComponent={loadingMore ? <ActivityIndicator color={colors.primary} style={{ marginTop: SPACING.base }} /> : null}
          ListEmptyComponent={
            <View style={{ alignItems: 'center', marginTop: SPACING.xl }}>
              <Buttercup size={64} pose="sleepy" />
              <Text style={{ marginTop: SPACING.sm, fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito' }}>
                No results, try different filters.
              </Text>
            </View>
          }
        />
      )}

      {/* Advanced filters modal */}
      <Modal visible={filtersVisible} transparent animationType="slide" onRequestClose={() => setFiltersVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface }]}>
            <View style={styles.modalHeader}>
              <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text }}>Filters</Text>
              <TouchableOpacity onPress={() => setFiltersVisible(false)}>
                <X size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: '75%' }}>
              <Text style={[styles.filterLabel, { color: colors.text }]}>Genre</Text>
              <View style={styles.genreWrap}>
                {ALL_GENRES.map((g) => (
                  <TouchableOpacity
                    key={g.id}
                    style={[
                      styles.genreChip,
                      { backgroundColor: colors.bg, borderColor: colors.separator },
                      selectedGenres.includes(g.id) && { backgroundColor: `${colors.primary}1F`, borderColor: colors.primary },
                    ]}
                    onPress={() => toggleGenre(g.id)}
                  >
                    <Text
                      style={[
                        styles.genreChipText,
                        { color: selectedGenres.includes(g.id) ? colors.text : colors.textSecondary },
                        selectedGenres.includes(g.id) && { fontFamily: 'Nunito-Bold' },
                      ]}
                    >
                      {g.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={[styles.filterLabel, { color: colors.text }]}>Year</Text>
              <TextInput
                style={[styles.filterInput, { backgroundColor: colors.bg, borderColor: colors.separator, color: colors.text }]}
                placeholder="e.g. 2023"
                placeholderTextColor={colors.textSecondary}
                keyboardType="number-pad"
                value={year}
                onChangeText={setYear}
              />

              <Text style={[styles.filterLabel, { color: colors.text }]}>Minimum Rating (0-10)</Text>
              <TextInput
                style={[styles.filterInput, { backgroundColor: colors.bg, borderColor: colors.separator, color: colors.text }]}
                placeholder="e.g. 7"
                placeholderTextColor={colors.textSecondary}
                keyboardType="numeric"
                value={minRating}
                onChangeText={setMinRating}
              />

              <Text style={[styles.filterLabel, { color: colors.text }]}>Original Language (code)</Text>
              <TextInput
                style={[styles.filterInput, { backgroundColor: colors.bg, borderColor: colors.separator, color: colors.text }]}
                placeholder="e.g. en, ko, ja, hi"
                placeholderTextColor={colors.textSecondary}
                autoCapitalize="none"
                value={language}
                onChangeText={setLanguage}
              />

              <Text style={[styles.filterLabel, { color: colors.text }]}>Sort By</Text>
              {SORT_OPTIONS.map((opt) => (
                <TouchableOpacity
                  key={opt.value}
                  style={[styles.sortOption, { borderBottomColor: colors.border }]}
                  onPress={() => setSortBy(opt.value)}
                >
                  <Text style={{ color: sortBy === opt.value ? colors.text : colors.textSecondary, fontFamily: 'Nunito' }}>
                    {opt.label}
                  </Text>
                  {sortBy === opt.value && <Check size={16} color={colors.primary} />}
                </TouchableOpacity>
              ))}
            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity style={[styles.applyBtn, { backgroundColor: colors.primary }]} onPress={runDiscover}>
                <Text style={{ color: '#fff', fontFamily: 'Nunito-Bold' }}>Apply Filters</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const CARD_WIDTH_PCT = '31.5%';

const styles = StyleSheet.create({
  container: { flex: 1 },
  topRow: {
    flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center',
    paddingHorizontal: SPACING.lg, paddingTop: SPACING.sm, paddingBottom: SPACING.sm,
  },
  filterBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: SPACING.md, height: 36, borderRadius: 18,
    borderWidth: 1,
  },
  filterBtnText: { ...TYPOGRAPHY.captionBold },
  centerLoading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  card: { width: CARD_WIDTH_PCT },
  poster: { width: '100%', aspectRatio: 2 / 3, borderRadius: RADIUS.sm },
  posterPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject, borderRadius: RADIUS.sm,
    backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center',
  },
  typeBadge: {
    position: 'absolute', top: 4, left: 4,
    backgroundColor: 'rgba(8,15,26,0.8)', borderRadius: RADIUS.pill, paddingHorizontal: 6, paddingVertical: 2,
  },
  typeBadgeText: { color: '#fff', fontSize: 9, fontFamily: 'Nunito-Bold' },
  ratingPill: {
    position: 'absolute', top: 4, right: 4, flexDirection: 'row', alignItems: 'center', gap: 2,
    backgroundColor: 'rgba(8,15,26,0.8)', borderRadius: RADIUS.pill, paddingHorizontal: 5, paddingVertical: 2,
  },
  ratingPillText: { color: '#01b4e4', fontSize: 9, fontFamily: 'Nunito-Bold' },
  cardTitle: { ...TYPOGRAPHY.overline, marginTop: SPACING.xs },
  cardYear: { fontSize: 10, fontFamily: 'Nunito' },

  // Modal
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  modalCard: {
    borderTopLeftRadius: 22, borderTopRightRadius: 22,
    padding: SPACING.lg, maxHeight: '85%',
  },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.base },
  filterLabel: { ...TYPOGRAPHY.captionBold, marginTop: SPACING.base, marginBottom: SPACING.sm },
  genreWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  genreChip: {
    paddingVertical: 6, paddingHorizontal: SPACING.md, borderRadius: RADIUS.pill,
    borderWidth: 1,
  },
  genreChipText: { ...TYPOGRAPHY.caption },
  filterInput: {
    borderWidth: 1,
    borderRadius: RADIUS.md, padding: SPACING.base, fontFamily: 'Nunito',
  },
  sortOption: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingVertical: SPACING.sm, borderBottomWidth: 1,
  },
  modalActions: { flexDirection: 'row', gap: SPACING.base, marginTop: SPACING.lg },
  applyBtn: {
    flex: 1, alignItems: 'center', paddingVertical: SPACING.base,
    borderRadius: RADIUS.md,
  },
});
