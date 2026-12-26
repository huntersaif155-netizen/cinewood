import React, { useEffect, useState } from 'react';
import {
  View, Text, Image, FlatList, TouchableOpacity, ActivityIndicator, Alert, SafeAreaView,
} from 'react-native';
import { Film, Star, Layers } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, SPACING } from '../theme/tokens';
import { getCollectionDetails } from '../services/tmdb';
import { ensureContentDoc, logActivity } from '../services/db';
import { auth } from '../services/firebase';
import { MorphSource, runMorph } from '../components/CardMorph';

// Opened from a "Franchise" card in search (see TMDbSearchScreen /
// searchTMDbGrouped in services/tmdb.js). Lists every title in the TMDb
// collection in chronological (release date) order; tapping one behaves
// exactly like tapping it directly in search, ensures its content doc
// exists, then goes to ContentDetail.
export default function FranchiseScreen({ route, navigation }) {
  const { collectionId, name } = route.params || {};
  const colors = useThemeColors();
  const [collection, setCollection] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [openingId, setOpeningId] = useState(null);

  useEffect(() => {
    navigation.setOptions({ title: name || 'Franchise' });
  }, [name]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    getCollectionDetails(collectionId)
      .then((data) => { if (!cancelled) setCollection(data); })
      .catch((err) => { if (!cancelled) setError(err.message || "Couldn't load this franchise"); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [collectionId]);

  const openTitle = async (part, open) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setOpeningId(part.tmdbId);
    // Resolves to the navigate function (or null on failure); with `open`
    // (card-morph) it runs in parallel with the animation.
    const work = async () => {
    try {
      const user = auth.currentUser;
      const ref = await ensureContentDoc({
        tmdbId: part.tmdbId,
        mediaType: 'movie',
        name: part.name,
        thumbnailUrl: part.posterUrl,
        year: part.year ? Number(part.year) : null,
        genres: [],
        addedBy: user?.uid,
        overview: part.overview || null,
        tmdbRating: part.tmdbRating ?? null,
      });
      if (ref._created) {
        await logActivity({
          type: 'added_content',
          userId: user?.uid,
          userName: user?.displayName || 'Someone',
          contentId: ref.id,
          contentName: part.name,
        });
      }
      return () => navigation.navigate('ContentDetail', { contentId: ref.id, morph: !!open });
    } catch (err) {
      Alert.alert('Failed to open title', err.message);
      return null;
    } finally {
      setOpeningId(null);
    }
    };
    await runMorph(open, work);
  };

  if (loading) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={colors.primary} />
      </SafeAreaView>
    );
  }

  if (error || !collection) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: SPACING.lg }}>
        <Text style={{ ...TYPOGRAPHY.body, color: colors.textSecondary, textAlign: 'center' }}>
          {error || "Couldn't load this franchise."}
        </Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <FlatList
        data={collection.parts}
        keyExtractor={(p) => p.tmdbId}
        contentContainerStyle={{ padding: SPACING.base, paddingBottom: SPACING.xl }}
        ListHeaderComponent={
          <View style={{ marginBottom: SPACING.md }}>
            {collection.backdropUrl ? (
              <Image
                source={{ uri: collection.backdropUrl }}
                style={{ width: '100%', height: 160, borderRadius: 16, marginBottom: SPACING.md, backgroundColor: colors.surface }}
              />
            ) : null}
            <View className="flex-row items-center gap-1" style={{ marginBottom: SPACING.xs }}>
              <Layers size={13} color={colors.secondary} />
              <Text style={{ ...TYPOGRAPHY.overline, color: colors.secondary }}>
                Franchise · {collection.parts.length} titles
              </Text>
            </View>
            <Text style={{ ...TYPOGRAPHY.heading, color: colors.text, marginBottom: SPACING.xs }}>{collection.name}</Text>
            {collection.overview ? (
              <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.textSecondary, lineHeight: 20 }}>
                {collection.overview}
              </Text>
            ) : null}
          </View>
        }
        renderItem={({ item, index }) => (
          <MorphSource
            style={{ marginBottom: SPACING.sm }}
            box={{ x: 28, w: 56, h: 84, centerY: true }}
            radius={16}
            boxRadius={0}
            poster={item.posterUrl}
            nativeImage
            bg={colors.surface}
            borderColor={colors.border}
          >
          {(open, quick) => (
          <TouchableOpacity
            activeOpacity={0.8}
            disabled={openingId === item.tmdbId}
            onLongPress={() => quick(item)}
        delayLongPress={320}
        onPress={() => openTitle(item, open)}
            className="flex-row items-center rounded-2xl border overflow-hidden"
            style={{ backgroundColor: colors.surface, borderColor: colors.surface }}
          >
            <View style={{ width: 28, alignItems: 'center' }}>
              <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.textSecondary }}>{index + 1}</Text>
            </View>
            {item.posterUrl ? (
              <Image source={{ uri: item.posterUrl }} style={{ width: 56, height: 84, backgroundColor: colors.bg }} />
            ) : (
              <View className="items-center justify-center" style={{ width: 56, height: 84, backgroundColor: colors.bg }}>
                <Film size={20} color={colors.textSecondary} />
              </View>
            )}
            <View style={{ flex: 1, padding: SPACING.sm }}>
              <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.text }} numberOfLines={2}>{item.name}</Text>
              <View className="flex-row items-center gap-2" style={{ marginTop: 2 }}>
                {item.year ? <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>{item.year}</Text> : null}
                {item.tmdbRating != null && (
                  <View className="flex-row items-center gap-1">
                    <Star size={10} color={colors.secondary} fill={colors.secondary} />
                    <Text style={{ ...TYPOGRAPHY.caption, color: colors.secondary }}>{item.tmdbRating}</Text>
                  </View>
                )}
              </View>
            </View>
            {openingId === item.tmdbId && (
              <ActivityIndicator size="small" color={colors.primary} style={{ marginRight: SPACING.md }} />
            )}
          </TouchableOpacity>
          )}
          </MorphSource>
        )}
      />
    </SafeAreaView>
  );
}
