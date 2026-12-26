import React, { useState, useRef, useCallback } from 'react';
import { View, Text, TextInput, FlatList, TouchableOpacity, ActivityIndicator, Alert } from 'react-native';
import { Image } from 'expo-image';
import { Search, Film, Check, Plus } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { SPACING, RADIUS, TYPOGRAPHY } from '../theme/tokens';
import { searchTMDb } from '../services/tmdb';
import { getContentByTmdbId, ensureContentDoc, addItemToList } from '../services/db';
import { auth } from '../services/firebase';

const DEBOUNCE_MS = 400;

// Deliberately its own small screen rather than reusing TMDbSearchScreen —
// that screen's whole job is "open ContentDetail"; this one's job is "add
// to this list and stay put" so someone can add several titles in a row
// without bouncing in and out of search each time.
export default function AddToListScreen({ route, navigation }) {
  const colors = useThemeColors();
  const { listId, existingTmdbIds = [] } = route.params || {};
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [addedTmdbIds, setAddedTmdbIds] = useState(new Set(existingTmdbIds.map(String)));
  const [pendingTmdbId, setPendingTmdbId] = useState(null);
  const debounceRef = useRef(null);

  const runSearch = useCallback((text) => {
    setQuery(text);
    clearTimeout(debounceRef.current);
    if (!text.trim()) { setResults([]); setLoading(false); return; }
    setLoading(true);
    debounceRef.current = setTimeout(() => {
      searchTMDb(text).then(setResults).catch(() => setResults([])).finally(() => setLoading(false));
    }, DEBOUNCE_MS);
  }, []);

  const addItem = async (item) => {
    if (addedTmdbIds.has(item.tmdbId)) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setPendingTmdbId(item.tmdbId);
    try {
      const user = auth.currentUser;
      const content = await ensureContentDoc({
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
      await addItemToList(listId, {
        contentId: content.id,
        tmdbId: item.tmdbId,
        name: item.name,
        thumbnailUrl: item.posterUrl,
        mediaType: item.mediaType,
        year: item.year ? Number(item.year) : null,
      });
      setAddedTmdbIds((prev) => new Set(prev).add(item.tmdbId));
    } catch (err) {
      Alert.alert("Couldn't add that title", err.message);
    } finally {
      setPendingTmdbId(null);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ padding: SPACING.base, paddingBottom: SPACING.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: RADIUS.pill, paddingHorizontal: 14, paddingVertical: 10 }}>
          <Search size={17} color={colors.textSecondary} />
          <TextInput
            value={query}
            onChangeText={runSearch}
            placeholder="Search movies & shows to add…"
            placeholderTextColor={colors.textSecondary}
            style={{ flex: 1, ...TYPOGRAPHY.bodySmall, color: colors.text }}
            autoFocus
          />
        </View>
      </View>

      <FlatList
        data={results}
        keyExtractor={(item) => `${item.mediaType}-${item.tmdbId}`}
        contentContainerStyle={{ padding: SPACING.base, paddingTop: 0, paddingBottom: 40 }}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator color={colors.primary} style={{ marginTop: SPACING.xl }} />
          ) : query.trim() ? (
            <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, textAlign: 'center', marginTop: SPACING.xl }}>
              Nothing found for "{query}".
            </Text>
          ) : null
        }
        renderItem={({ item }) => {
          const added = addedTmdbIds.has(item.tmdbId);
          return (
            <TouchableOpacity
              activeOpacity={0.8}
              disabled={pendingTmdbId === item.tmdbId || added}
              onPress={() => addItem(item)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.md, paddingVertical: SPACING.sm, opacity: added ? 0.6 : 1 }}
            >
              {item.posterUrl ? (
                <Image source={{ uri: item.posterUrl }} style={{ width: 48, height: 72, borderRadius: RADIUS.sm - 2, backgroundColor: colors.surface }} contentFit="cover" cachePolicy="memory-disk" />
              ) : (
                <View style={{ width: 48, height: 72, borderRadius: RADIUS.sm - 2, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }}>
                  <Film size={18} color={colors.textSecondary} />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, ...TYPOGRAPHY.bodySmallBold }} numberOfLines={1}>{item.name}</Text>
                <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, marginTop: 1 }}>
                  {item.mediaType === 'tv' ? 'TV' : 'Movie'}{item.year ? ` · ${item.year}` : ''}
                </Text>
              </View>
              {pendingTmdbId === item.tmdbId ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <View style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: added ? colors.success + '33' : `${colors.primary}1F` }}>
                  {added ? <Check size={16} color={colors.success} /> : <Plus size={16} color={colors.primary} />}
                </View>
              )}
            </TouchableOpacity>
          );
        }}
      />
    </View>
  );
}
