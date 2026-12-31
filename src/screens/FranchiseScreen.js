import React, { useEffect, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, ActivityIndicator, Alert, SafeAreaView } from 'react-native';
import { Image } from 'expo-image';
import { Film, Star, Layers, Clapperboard, Check } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, SPACING } from '../theme/tokens';
import { getCollectionDetails, getCollectionMovieIds } from '../services/tmdb';
import {
  ensureContentDoc, logActivity, getAllContent, getUserRatings, isInWatchlist, addRating,
} from '../services/db';
import { recordRatingAdded, evaluateBadgeProgress, checkAndRecordFranchiseCompletion } from '../services/badges';
import { evaluateDuelCandidates } from '../services/duelsApi';
import { auth } from '../services/firebase';
import { MorphSource, runMorph } from '../components/CardMorph';
import FranchiseRatingModal from '../components/FranchiseRatingModal';

// Opened from a "Franchise" card in search (see TMDbSearchScreen /
// searchTMDbGrouped in services/tmdb.js). Lists every title in the TMDb
// collection in chronological (release date) order; tapping one behaves
// exactly like tapping it directly in search, ensures its content doc
// exists, then goes to ContentDetail.
//
// "Rate from franchise": a header button opens FranchiseRatingModal, the
// season-rating-style flow but one rating per title instead of one field
// on a show doc. myRatingsByTmdbId tracks which titles in this collection
// the user has already rated, so returning to a partly-rated franchise
// offers "Continue rating franchise" and only asks about the rest.
export default function FranchiseScreen({ route, navigation }) {
  const { collectionId, name } = route.params || {};
  const colors = useThemeColors();
  const [collection, setCollection] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [openingId, setOpeningId] = useState(null);

  const [myRatingsByTmdbId, setMyRatingsByTmdbId] = useState({});
  const [ratingModalVisible, setRatingModalVisible] = useState(false);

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

  // Which of this collection's titles the user already has a rating for,
  // so the rating modal knows what to lock and "Continue rating" can show.
  useEffect(() => {
    if (!collection || !auth.currentUser) return;
    let cancelled = false;
    (async () => {
      try {
        const allContent = await getAllContent();
        const pairs = await getUserRatings(auth.currentUser.uid, { allContent });
        const map = {};
        pairs.forEach(({ content, rating }) => {
          if (content?.tmdbId != null && content.mediaType !== 'tv') map[String(content.tmdbId)] = rating.stars;
        });
        if (!cancelled) setMyRatingsByTmdbId(map);
      } catch {
        // Not fatal, the modal just starts without any locked titles.
      }
    })();
    return () => { cancelled = true; };
  }, [collection]);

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

  // One title at a time: ensure its content doc, then run the same "new
  // rating" pipeline ContentDetailScreen uses (badge stats, activity feed,
  // duel candidates). No predictions here, Movie Psychic is a
  // single-title flow this bulk picker doesn't go through.
  const handleSubmitFranchiseRatings = async (newRatings) => {
    const uid = auth.currentUser?.uid;
    const userName = auth.currentUser?.displayName || 'Someone';
    if (!uid || !collection) return;

    const entries = Object.entries(newRatings).filter(([, v]) => v != null);
    const succeeded = {};
    const failedNames = [];

    for (const [tmdbIdStr, stars] of entries) {
      const part = collection.parts.find((p) => String(p.tmdbId) === tmdbIdStr);
      if (!part) continue;
      try {
        const ref = await ensureContentDoc({
          tmdbId: part.tmdbId,
          mediaType: 'movie',
          name: part.name,
          thumbnailUrl: part.posterUrl,
          year: part.year ? Number(part.year) : null,
          genres: [],
          addedBy: uid,
          overview: part.overview || null,
          tmdbRating: part.tmdbRating ?? null,
        });

        const wasFirstRatingOnContent = (ref.ratingCount || 0) === 0;
        const communityRatingsCount = ref.ratingCount || 0;
        const communityAvgExcludingSelf = communityRatingsCount > 0 ? (ref.ratingSum || 0) / communityRatingsCount : null;
        const wasInWatchlistAtSubmit = await isInWatchlist(uid, ref.id).catch(() => false);

        const stats = await recordRatingAdded(uid, {
          contentId: ref.id, stars, contentGenres: ref.genres, contentYear: ref.year,
          wasFirstRatingOnContent, wasInWatchlist: wasInWatchlistAtSubmit,
          director: ref.director || null, collectionId,
          popularity: ref.popularity || null, voteCount: ref.voteCount || null, releaseDate: ref.releaseDate || null,
          communityAvgExcludingSelf, communityRatingsCount,
          runtimeMinutes: ref.runtimeMinutes, mediaType: 'movie', isPartial: false,
        }).catch(() => null);

        await Promise.all([
          addRating({
            contentId: ref.id, userId: uid, userName, stars, recommendPercent: null,
            badgeMeta: stats?._badgeMeta || null,
            visibility: 'everyone', visibilityUserIds: [],
          }),
          logActivity({
            type: 'rated', userId: uid, userName,
            contentId: ref.id, contentName: part.name,
            extra: { stars },
            visibility: 'everyone', visibilityUserIds: [],
          }).catch(() => {}),
        ]);

        if (stats) evaluateBadgeProgress(uid, stats).catch(() => {});
        evaluateDuelCandidates(ref.id).catch(() => {});

        succeeded[tmdbIdStr] = stars;
      } catch (err) {
        failedNames.push(part.name);
      }
    }

    if (Object.keys(succeeded).length > 0) {
      setMyRatingsByTmdbId((prev) => ({ ...prev, ...succeeded }));
      checkAndRecordFranchiseCompletion(uid, collectionId, getCollectionMovieIds).catch(() => {});
    }
    setRatingModalVisible(false);
    if (failedNames.length) {
      Alert.alert("Some titles didn't save", failedNames.join(', '));
    }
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

  const ratedCount = collection.parts.filter((p) => myRatingsByTmdbId[String(p.tmdbId)] != null).length;
  const allRated = ratedCount > 0 && ratedCount === collection.parts.length;
  const ratingButtonLabel = allRated
    ? 'All titles rated'
    : ratedCount > 0
      ? 'Continue rating franchise'
      : 'Rate from franchise';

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
              <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.textSecondary, lineHeight: 20, marginBottom: SPACING.md }}>
                {collection.overview}
              </Text>
            ) : null}
            <TouchableOpacity
              activeOpacity={allRated ? 1 : 0.85}
              disabled={allRated}
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); setRatingModalVisible(true); }}
              className="flex-row items-center justify-center rounded-2xl"
              style={{ gap: 8, paddingVertical: 13, backgroundColor: allRated ? colors.surface : colors.primary }}
            >
              {allRated ? <Check size={17} color={colors.success} /> : <Clapperboard size={17} color="#fff" />}
              <Text style={{ ...TYPOGRAPHY.bodyBold, color: allRated ? colors.success : '#fff' }}>{ratingButtonLabel}</Text>
            </TouchableOpacity>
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
                {myRatingsByTmdbId[String(item.tmdbId)] != null && (
                  <View className="flex-row items-center gap-1">
                    <Star size={10} color={colors.primary} fill={colors.primary} />
                    <Text style={{ ...TYPOGRAPHY.caption, color: colors.primary }}>You: {myRatingsByTmdbId[String(item.tmdbId)]}</Text>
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

      <FranchiseRatingModal
        visible={ratingModalVisible}
        parts={collection.parts}
        initialRatings={myRatingsByTmdbId}
        onSubmit={handleSubmitFranchiseRatings}
        onCancel={() => setRatingModalVisible(false)}
      />
    </SafeAreaView>
  );
}
