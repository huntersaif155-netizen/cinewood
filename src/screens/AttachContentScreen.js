import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, FlatList, TouchableOpacity, StyleSheet, ActivityIndicator, Alert, SafeAreaView, Platform } from 'react-native';
import { Image } from 'expo-image';
import { Film, Send, Search, CloudDownload } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, RADIUS, SPACING } from '../theme/tokens';
import Buttercup from '../components/Buttercup';
import { searchTMDb } from '../services/tmdb';
import { ensureContentDoc, getAllContent } from '../services/db';
import { auth } from '../services/firebase';

// Picks a title to drop into a chat as a content card. Searches your own
// library first (instant, no network) and TMDb underneath, same source
// TMDbSearchScreen uses, but selecting here returns you to the chat instead
// of opening the detail page.
export default function AttachContentScreen({ navigation, route }) {
  const colors = useThemeColors();
  const { chatId } = route.params;
  const [query, setQuery] = useState('');
  const [libraryResults, setLibraryResults] = useState([]);
  const [tmdbResults, setTmdbResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [pickingId, setPickingId] = useState(null);
  const debounceRef = useRef(null);
  const libraryRef = useRef([]);

  useEffect(() => {
    getAllContent().then((all) => { libraryRef.current = all; });
  }, []);

  const runSearch = useCallback(async (q) => {
    const trimmed = q.trim().toLowerCase();
    if (!trimmed) { setLibraryResults([]); setTmdbResults([]); return; }

    setLibraryResults(libraryRef.current.filter((c) => c.name?.toLowerCase().includes(trimmed)).slice(0, 8));

    setSearching(true);
    try {
      const res = await searchTMDb(q);
      setTmdbResults(res);
    } catch (err) {
      // Library results still show even if TMDb is unreachable.
    } finally {
      setSearching(false);
    }
  }, []);

  useEffect(() => {
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => runSearch(query), 350);
    return () => clearTimeout(debounceRef.current);
  }, [query, runSearch]);

  const attachAndReturn = (contentDoc) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    navigation.navigate('Chat', {
      chatId,
      attachedContent: {
        contentId: contentDoc.id,
        name: contentDoc.name,
        thumbnailUrl: contentDoc.thumbnailUrl || null,
        year: contentDoc.year || null,
        genres: contentDoc.genres || [],
        mediaType: contentDoc.mediaType || null,
      },
    });
  };

  const pickFromLibrary = (item) => attachAndReturn(item);

  const pickFromTmdb = async (item) => {
    setPickingId(item.tmdbId);
    try {
      const contentDoc = await ensureContentDoc({
        tmdbId: item.tmdbId,
        mediaType: item.mediaType || null,
        name: item.name,
        thumbnailUrl: item.posterUrl,
        year: item.year ? Number(item.year) : null,
        genres: item.genres || [],
        addedBy: auth.currentUser?.uid,
        overview: item.overview || null,
        tmdbRating: item.tmdbRating ?? null,
      });
      attachAndReturn(contentDoc);
    } catch (err) {
      Alert.alert('Failed to attach', err.message);
    } finally {
      setPickingId(null);
    }
  };

  const renderLibraryItem = ({ item }) => (
    <TouchableOpacity
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.surface }]}
      activeOpacity={0.8}
      onPress={() => pickFromLibrary(item)}
    >
      {item.thumbnailUrl ? (
        <Image source={{ uri: item.thumbnailUrl }} style={[styles.poster, { backgroundColor: colors.surface }]} />
      ) : (
        <View style={[styles.poster, styles.posterPlaceholder, { backgroundColor: colors.surface }]}>
          <Film size={22} color={colors.textSecondary} />
        </View>
      )}
      <View style={styles.info}>
        <Text style={{ fontSize: 15, color: colors.text, fontFamily: 'Nunito-Bold' }} numberOfLines={1}>{item.name}</Text>
        <Text style={{ fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito' }} numberOfLines={1}>
          {[item.year, ...(item.genres || []).slice(0, 2)].filter(Boolean).join(' · ')}
        </Text>
        <View style={styles.addRow}>
          <Send size={13} color={colors.primary} />
          <Text style={[styles.addText, { color: colors.primary }]}>Already in library, tap to send</Text>
        </View>
      </View>
    </TouchableOpacity>
  );

  const renderTmdbItem = ({ item }) => (
    <TouchableOpacity
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.surface }]}
      activeOpacity={0.8}
      onPress={() => pickFromTmdb(item)}
      disabled={pickingId === item.tmdbId}
    >
      {item.posterUrl ? (
        <Image source={{ uri: item.posterUrl }} style={[styles.poster, { backgroundColor: colors.surface }]} />
      ) : (
        <View style={[styles.poster, styles.posterPlaceholder, { backgroundColor: colors.surface }]}>
          <Film size={22} color={colors.textSecondary} />
        </View>
      )}
      <View style={styles.info}>
        <Text style={{ fontSize: 15, color: colors.text, fontFamily: 'Nunito-Bold' }} numberOfLines={1}>{item.name}</Text>
        <Text style={{ fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito' }} numberOfLines={1}>
          {[item.year, ...(item.genres || []).slice(0, 2)].filter(Boolean).join(' · ')}
        </Text>
        <View style={styles.addRow}>
          {pickingId === item.tmdbId ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <>
              <CloudDownload size={13} color={colors.primary} />
              <Text style={[styles.addText, { color: colors.primary }]}>From TMDb, tap to add &amp; send</Text>
            </>
          )}
        </View>
      </View>
    </TouchableOpacity>
  );

  const tmdbFiltered = tmdbResults.filter(
    (t) => !libraryResults.some((l) => String(l.tmdbId) === String(t.tmdbId))
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={styles.searchWrap}>
        <View style={[styles.searchBar, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
          <Search size={17} color={colors.textSecondary} />
          <TextInput
            style={[styles.input, { color: colors.text }]}
            placeholder="Search a movie or show to attach…"
            placeholderTextColor={colors.textSecondary}
            value={query}
            onChangeText={setQuery}
            autoFocus
            returnKeyType="search"
          />
          {searching && <ActivityIndicator size="small" color={colors.primary} />}
        </View>
      </View>

      <FlatList
        data={[...libraryResults.map((i) => ({ ...i, _src: 'lib' })), ...tmdbFiltered.map((i) => ({ ...i, _src: 'tmdb' }))]}
        keyExtractor={(item) => (item._src === 'lib' ? `lib-${item.id}` : `tmdb-${item.tmdbId}`)}
        renderItem={({ item }) => (item._src === 'lib' ? renderLibraryItem({ item }) : renderTmdbItem({ item }))}
        contentContainerStyle={{ padding: SPACING.lg, gap: SPACING.sm }}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          !searching && query.trim() ? (
            <View style={{ alignItems: 'center', marginTop: SPACING.xl }}>
              <Buttercup size={64} pose="sleepy" />
              <Text style={{ marginTop: SPACING.sm, textAlign: 'center', fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito' }}>
                No results for "{query}".
              </Text>
            </View>
          ) : !query.trim() ? (
            <View style={styles.hint}>
              <Buttercup size={64} pose="neutral" />
              <Text style={{ marginTop: SPACING.base, textAlign: 'center', fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito' }}>
                Search for a title to drop into the chat.
              </Text>
            </View>
          ) : null
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  searchWrap: { paddingHorizontal: SPACING.lg, paddingTop: SPACING.sm, paddingBottom: SPACING.sm },
  searchBar: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    borderRadius: RADIUS.pill,
    borderWidth: 1, paddingHorizontal: SPACING.base,
    paddingVertical: Platform.OS === 'ios' ? 10 : 6,
  },
  input: { flex: 1, ...TYPOGRAPHY.body },
  card: {
    flexDirection: 'row', borderRadius: RADIUS.md,
    borderWidth: 1, overflow: 'hidden',
  },
  poster: { width: 56, height: 84 },
  posterPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  info: { flex: 1, padding: SPACING.sm, justifyContent: 'center', gap: 2 },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, marginTop: SPACING.xs },
  addText: { ...TYPOGRAPHY.micro },
  hint: { alignItems: 'center', paddingTop: 64 },
});
