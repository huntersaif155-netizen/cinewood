import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View, Text, TextInput, FlatList, Image, TouchableOpacity,
  StyleSheet, ActivityIndicator, Alert, Animated, SafeAreaView, Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, spacing, radius, typography } from '../theme/theme';
import { searchTMDb } from '../services/tmdb';
import { getContentByTmdbId, addContent, logActivity } from '../services/db';
import { auth } from '../services/firebase';

function ResultCard({ item, onPress, loading, index }) {
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(16)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 300, delay: index * 50, useNativeDriver: true }),
      Animated.timing(slideAnim, { toValue: 0, duration: 280, delay: index * 50, useNativeDriver: true }),
    ]).start();
  }, []);

  return (
    <Animated.View style={{ opacity: fadeAnim, transform: [{ translateY: slideAnim }] }}>
      <TouchableOpacity
        style={styles.card}
        onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onPress(); }}
        activeOpacity={0.8}
        disabled={loading}
      >
        {item.posterUrl ? (
          <Image source={{ uri: item.posterUrl }} style={styles.poster} />
        ) : (
          <View style={[styles.poster, styles.posterPlaceholder]}>
            <Ionicons name="film-outline" size={28} color={colors.textSecondary} />
          </View>
        )}
        <View style={styles.info}>
          <View style={styles.typeRow}>
            <View style={[styles.typeBadge, item.mediaType === 'tv' && styles.typeBadgeTv]}>
              <Text style={[styles.typeText, item.mediaType === 'tv' && styles.typeTextTv]}>
                {item.mediaType === 'tv' ? 'TV' : 'Movie'}
              </Text>
            </View>
            {item.tmdbRating != null && (
              <View style={styles.tmdbRating}>
                <Ionicons name="star" size={11} color="#01b4e4" />
                <Text style={styles.tmdbRatingText}>{item.tmdbRating}</Text>
              </View>
            )}
            {item.year ? <Text style={[typography.caption, { fontSize: 12 }]}>{item.year}</Text> : null}
          </View>

          <Text style={[typography.body, { fontWeight: '700', marginTop: 4 }]} numberOfLines={2}>
            {item.name}
          </Text>

          {item.genres?.length > 0 && (
            <Text style={[typography.caption, { fontSize: 12 }]} numberOfLines={1}>
              {item.genres.slice(0, 3).join(' · ')}
            </Text>
          )}

          {item.overview ? (
            <Text style={[typography.caption, { marginTop: 4, lineHeight: 17 }]} numberOfLines={2}>
              {item.overview}
            </Text>
          ) : null}

          <View style={styles.addRow}>
            {loading ? (
              <ActivityIndicator size="small" color={colors.accentBlue} />
            ) : (
              <>
                <Ionicons name="add-circle-outline" size={16} color={colors.accentBlue} />
                <Text style={styles.addText}>Tap to add &amp; rate</Text>
              </>
            )}
          </View>
        </View>
      </TouchableOpacity>
    </Animated.View>
  );
}

export default function TMDbSearchScreen({ navigation }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [loadingId, setLoadingId] = useState(null);
  const debounceRef = useRef(null);
  const inputRef = useRef(null);

  const runSearch = useCallback(async (q) => {
    if (!q.trim()) { setResults([]); return; }
    setSearching(true);
    try {
      const res = await searchTMDb(q);
      setResults(res);
    } catch (err) {
      Alert.alert('Search failed', err.message);
    } finally {
      setSearching(false);
    }
  }, []);

  useEffect(() => {
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => runSearch(query), 350);
    return () => clearTimeout(debounceRef.current);
  }, [query, runSearch]);

  const handleSelect = async (item) => {
    setLoadingId(item.tmdbId);
    try {
      const existing = await getContentByTmdbId(item.tmdbId);
      if (existing) {
        navigation.navigate('ContentDetail', { contentId: existing.id });
        return;
      }

      const user = auth.currentUser;
      const ref = await addContent({
        name: item.name,
        thumbnailUrl: item.posterUrl,
        year: item.year ? Number(item.year) : null,
        genres: item.genres || [],
        addedBy: user?.uid,
        tmdbId: item.tmdbId,
        overview: item.overview || null,
        mediaType: item.mediaType || null,
      });

      await logActivity({
        type: 'added_content',
        userId: user?.uid,
        userName: user?.displayName || 'Someone',
        contentId: ref.id,
        contentName: item.name,
      });

      navigation.navigate('ContentDetail', { contentId: ref.id });
    } catch (err) {
      Alert.alert('Failed to add', err.message);
    } finally {
      setLoadingId(null);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Compact, rounded search bar — sits below the nav header */}
      <View style={styles.searchWrap}>
        <View style={styles.searchBar}>
          <Ionicons name="search-outline" size={17} color={colors.textSecondary} style={{ marginLeft: 2 }} />
          <TextInput
            ref={inputRef}
            style={styles.input}
            placeholder="Movies, TV shows…"
            placeholderTextColor={colors.textSecondary}
            value={query}
            onChangeText={setQuery}
            autoFocus
            returnKeyType="search"
            clearButtonMode="while-editing"
          />
          {searching ? (
            <ActivityIndicator size="small" color={colors.accentBlue} style={{ marginRight: 4 }} />
          ) : query.length > 0 ? (
            <TouchableOpacity onPress={() => setQuery('')} style={{ padding: 4 }}>
              <Ionicons name="close-circle" size={16} color={colors.textSecondary} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      <FlatList
        data={results}
        keyExtractor={(item) => item.tmdbId}
        contentContainerStyle={{ padding: spacing.lg, gap: spacing.md }}
        renderItem={({ item, index }) => (
          <ResultCard
            item={item}
            index={index}
            onPress={() => handleSelect(item)}
            loading={loadingId === item.tmdbId}
          />
        )}
        ListEmptyComponent={
          !searching && query.trim() ? (
            <Text style={[typography.caption, { textAlign: 'center', marginTop: spacing.xl }]}>
              No results for "{query}".
            </Text>
          ) : !query.trim() ? (
            <View style={styles.hint}>
              <Ionicons name="film-outline" size={52} color={colors.border} />
              <Text style={[typography.caption, { marginTop: spacing.md, textAlign: 'center', lineHeight: 20 }]}>
                Search any movie or TV show.{'\n'}Tap a result to add it and rate it.
              </Text>
            </View>
          ) : null
        }
        keyboardShouldPersistTaps="handled"
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },

  // Search bar — compact pill style, not a full-width border bar
  searchWrap: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: Platform?.OS === 'ios' ? 10 : 6,
  },
  input: {
    flex: 1,
    fontSize: 15,
    color: colors.textPrimary,
  },

  // Result cards
  card: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  poster: { width: 80, height: 120, backgroundColor: colors.surfaceElevated },
  posterPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  info: { flex: 1, padding: spacing.md, justifyContent: 'space-between' },
  typeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  typeBadge: {
    backgroundColor: colors.accentBlueDim, borderRadius: radius.pill,
    paddingHorizontal: 8, paddingVertical: 2,
  },
  typeBadgeTv: { backgroundColor: '#2a1a4a' },
  typeText: { color: colors.accentBlue, fontSize: 11, fontWeight: '700' },
  typeTextTv: { color: '#a78bfa' },
  tmdbRating: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  tmdbRatingText: { color: '#01b4e4', fontSize: 12, fontWeight: '600' },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: spacing.sm },
  addText: { color: colors.accentBlue, fontSize: 13 },
  hint: { alignItems: 'center', paddingTop: spacing.xl * 2 },
});
