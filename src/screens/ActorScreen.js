import { tabSwipeGuardProps } from '../services/tabSwipeLock';
import React, { useEffect, useState } from 'react';
import { View, Text, FlatList, ScrollView, TouchableOpacity, ActivityIndicator, Dimensions, Alert } from 'react-native';
import { Image } from 'expo-image';
import { MorphSource, runMorph } from '../components/CardMorph';
import { User, Film, Star } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, RADIUS, SPACING } from '../theme/tokens';
import { getContentByTmdbId, ensureContentDoc, logActivity, followPerson, unfollowPerson, isFollowingPerson } from '../services/db';
import { auth } from '../services/firebase';
import { useIsScreenFocused } from '../hooks/useIsScreenFocused';
import FollowButton from '../components/FollowButton';
import PersonStatsRow from '../components/PersonStatsRow';
import { SkeletonBlock } from '../components/Skeleton';
import usePersonProfile from '../hooks/usePersonProfile';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const GRID_GAP = 10;
const GRID_COLUMNS = 3;
const SCREEN_PADDING = 20;
const POSTER_WIDTH = (SCREEN_WIDTH - SCREEN_PADDING * 2 - GRID_GAP * (GRID_COLUMNS - 1)) / GRID_COLUMNS;
const AVATAR_SIZE = 84;
const TOP_CARD_W = 100;
const TOP_CARD_H = 150;

export default function ActorScreen({ route, navigation }) {
  const colors = useThemeColors();
  const { personId, personName, profileUrl, department } = route.params || {};
  const { loading, profile, ratedCount } = usePersonProfile(personId, department || 'Acting');
  const credits = profile?.grid || [];
  const [bioExpanded, setBioExpanded] = useState(false);
  const [openingTmdbId, setOpeningTmdbId] = useState(null);
  const [isFollowing, setIsFollowing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const isFocused = useIsScreenFocused();

  useEffect(() => {
    navigation.setOptions({ title: personName || 'Filmography' });
  }, [navigation, personName]);

  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid || !personId) return;
    isFollowingPerson(uid, personId).then(setIsFollowing).catch(() => {});
  }, [personId]);

  const toggleFollow = async () => {
    const uid = auth.currentUser?.uid;
    if (!uid || followBusy) return;
    setFollowBusy(true);
    const next = !isFollowing;
    setIsFollowing(next); // optimistic: a follow toggle failing silently and
    // reverting a moment later is a much better feel than a spinner-gated tap
    try {
      if (next) {
        await followPerson(uid, { personId, name: personName, profileUrl, department });
      } else {
        await unfollowPerson(uid, personId);
      }
    } catch {
      setIsFollowing(!next);
    } finally {
      setFollowBusy(false);
    }
  };

  const openTitle = async (item, open) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setOpeningTmdbId(item.tmdbId);
    // Resolves to the navigate function (or null on failure); with `open`
    // (card-morph) it runs in parallel with the animation.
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
          type: 'added_content',
          userId: user?.uid,
          userName: user?.displayName || 'Someone',
          contentId: ref.id,
          contentName: item.name,
          thumbnailUrl: item.posterUrl,
        }).catch(() => {});
      }

      return () => {
        if (isFocused.current) navigation.navigate('ContentDetail', { contentId: ref.id, morph: !!open });
      };
    } catch (err) {
      Alert.alert("Couldn't open that title", err.message);
      return null;
    } finally {
      setOpeningTmdbId(null);
    }
    };
    await runMorph(open, work);
  };

  const details = profile?.details;
  const topTitles = profile?.topTitles || [];
  const bio = details?.bio || null;
  // "Actor, 51 years old, London, UK" style line. Pieces that TMDb does not
  // have are simply left out.
  const subtitleLine = (() => {
    const role = (department || details?.department) === 'Directing' ? 'Director' : 'Actor';
    const bits = [role];
    if (details?.birthday) {
      const year = details.birthday.slice(0, 4);
      bits.push(details.deathday ? `${year} to ${details.deathday.slice(0, 4)}` : `Born ${year}${details.age != null ? ` (age ${details.age})` : ''}`);
    }
    if (details?.birthplace) bits.push(details.birthplace);
    return bits.join(' \u00B7 ');
  })();

  return (
    <View className="flex-1" style={{ backgroundColor: colors.bg }}>
      <FlatList
        data={credits}
        numColumns={GRID_COLUMNS}
        keyExtractor={(item) => `${item.mediaType}-${item.tmdbId}`}
        contentContainerStyle={{ padding: SCREEN_PADDING, paddingBottom: SPACING.xl }}
        columnWrapperStyle={{ gap: GRID_GAP, marginBottom: SPACING.md }}
        removeClippedSubviews
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        windowSize={7}
        ListHeaderComponent={
          <View className="items-center gap-1" style={{ marginBottom: 20 }}>
            {profileUrl ? (
              <Image
                source={{ uri: profileUrl }}
                style={{ width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: AVATAR_SIZE / 2, marginBottom: SPACING.sm, borderWidth: 2, borderColor: colors.border }}
                contentFit="cover"
                transition={150}
                cachePolicy="memory-disk"
              />
            ) : (
              <View
                className="items-center justify-center"
                style={{ width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: AVATAR_SIZE / 2, marginBottom: SPACING.sm, borderWidth: 2, borderColor: colors.surface, backgroundColor: colors.surface }}
              >
                <User size={28} color={colors.textSecondary} />
              </View>
            )}
            <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text }}>{personName}</Text>
            {!!subtitleLine && (
              <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, textAlign: 'center', marginBottom: 10 }}>
                {subtitleLine}
              </Text>
            )}
            <FollowButton isFollowing={isFollowing} onToggle={toggleFollow} busy={followBusy} />

            <View style={{ alignSelf: 'stretch', marginTop: 4 }}>
              <PersonStatsRow stats={profile?.stats} ratedCount={ratedCount} loading={loading} />
            </View>

            {loading && (
              <View style={{ alignSelf: 'stretch', marginTop: SPACING.lg, gap: 8 }}>
                <SkeletonBlock width={150} height={12} radius={6} />
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  {[0, 1, 2].map((i) => <SkeletonBlock key={i} width={TOP_CARD_W} height={TOP_CARD_H} radius={RADIUS.sm} />)}
                </View>
              </View>
            )}

            {topTitles.length > 0 && (
              <View style={{ alignSelf: 'stretch', marginTop: SPACING.lg }}>
                <Text style={{ ...TYPOGRAPHY.overline, color: colors.textSecondary, marginBottom: SPACING.sm }}>
                  TOP {topTitles.length} POPULAR TITLES
                </Text>
                <ScrollView
                  horizontal
                  {...tabSwipeGuardProps}
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 10, paddingRight: SCREEN_PADDING }}
                  style={{ marginHorizontal: -SCREEN_PADDING, paddingLeft: SCREEN_PADDING }}
                >
                  {topTitles.map((item, index) => (
                    <MorphSource
                      key={`${item.mediaType}-${item.tmdbId}`}
                      style={{ width: TOP_CARD_W }}
                      box={{ x: 0, y: 0, w: TOP_CARD_W, h: TOP_CARD_H }}
                      radius={RADIUS.sm}
                      poster={item.posterUrl}
                    >
                      {(open, quick) => (
                        <TouchableOpacity
                          style={{ width: TOP_CARD_W, alignItems: 'flex-start' }}
                          activeOpacity={0.85}
                          disabled={openingTmdbId === item.tmdbId}
                          onLongPress={() => quick(item)}
        delayLongPress={320}
        onPress={() => openTitle(item, open)}
                        >
                          <Image
                            source={{ uri: item.posterUrl }}
                            style={{ width: TOP_CARD_W, height: TOP_CARD_H, borderRadius: RADIUS.sm, backgroundColor: colors.surface }}
                            contentFit="cover"
                            transition={150}
                            cachePolicy="memory-disk"
                          />
                          <View
                            style={{
                              position: 'absolute', top: 6, left: 6, minWidth: 22, height: 22, paddingHorizontal: 5,
                              borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.65)',
                            }}
                          >
                            <Text style={{ color: '#fff', fontFamily: 'Nunito-Bold', fontSize: 11 }}>{index + 1}</Text>
                          </View>
                          {openingTmdbId === item.tmdbId && (
                            <View
                              className="absolute top-0 left-0 right-0 items-center justify-center"
                              style={{ height: TOP_CARD_H, borderRadius: RADIUS.sm, backgroundColor: 'rgba(0,0,0,0.45)' }}
                            >
                              <ActivityIndicator size="small" color="#fff" />
                            </View>
                          )}
                          <Text style={{ color: colors.text, ...TYPOGRAPHY.overline, marginTop: SPACING.xs }} numberOfLines={2}>{item.name}</Text>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 1 }}>
                            {item.year ? <Text style={{ color: colors.textSecondary, fontSize: 10, fontFamily: 'Nunito' }}>{item.year}</Text> : null}
                            {item.tmdbRating != null && (
                              <>
                                <Star size={9} color={colors.secondary} fill={colors.secondary} />
                                <Text style={{ color: colors.secondary, fontSize: 10, fontFamily: 'Nunito-Bold' }}>{item.tmdbRating}</Text>
                              </>
                            )}
                          </View>
                        </TouchableOpacity>
                      )}
                    </MorphSource>
                  ))}
                </ScrollView>
              </View>
            )}

            {!!bio && (
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => setBioExpanded((v) => !v)}
                style={{ alignSelf: 'stretch', marginTop: SPACING.lg }}
              >
                <Text style={{ ...TYPOGRAPHY.overline, color: colors.textSecondary, marginBottom: SPACING.xs }}>ABOUT</Text>
                <Text
                  numberOfLines={bioExpanded ? undefined : 4}
                  style={{ ...TYPOGRAPHY.caption, color: colors.text, lineHeight: 19 }}
                >
                  {bio}
                </Text>
                {bio.length > 240 && (
                  <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.primary, marginTop: 4 }}>
                    {bioExpanded ? 'Show less' : 'Read more'}
                  </Text>
                )}
              </TouchableOpacity>
            )}

            {credits.length > 0 && (
              <View style={{ alignSelf: 'stretch', marginTop: SPACING.lg }}>
                <Text style={{ ...TYPOGRAPHY.overline, color: colors.textSecondary }}>
                  FILMOGRAPHY{profile?.stats?.total > credits.length ? ` (${credits.length} MOST POPULAR OF ${profile.stats.total})` : ''}
                </Text>
              </View>
            )}
          </View>
        }
        ListEmptyComponent={
          loading ? null : (
            <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, textAlign: 'center', marginTop: SPACING.xl }}>
              Nothing found for this person.
            </Text>
          )
        }
        renderItem={({ item }) => (
          <MorphSource
            style={{ width: POSTER_WIDTH }}
            box={{ x: 0, y: 0, w: POSTER_WIDTH, h: POSTER_WIDTH * 1.5 }}
            radius={RADIUS.sm}
            poster={item.posterUrl}
          >
          {(open, quick) => (
          <TouchableOpacity
            style={{ width: POSTER_WIDTH }}
            activeOpacity={0.85}
            disabled={openingTmdbId === item.tmdbId}
            onLongPress={() => quick(item)}
        delayLongPress={320}
        onPress={() => openTitle(item, open)}
          >
            {item.posterUrl ? (
              <Image
                source={{ uri: item.posterUrl }}
                style={{ width: POSTER_WIDTH, height: POSTER_WIDTH * 1.5, borderRadius: RADIUS.sm, backgroundColor: colors.surface }}
                contentFit="cover"
                transition={150}
                cachePolicy="memory-disk"
              />
            ) : (
              <View
                className="items-center justify-center"
                style={{ width: POSTER_WIDTH, height: POSTER_WIDTH * 1.5, borderRadius: RADIUS.sm, backgroundColor: colors.surface }}
              >
                <Film size={22} color={colors.textSecondary} />
              </View>
            )}
            {openingTmdbId === item.tmdbId && (
              <View
                className="absolute top-0 left-0 right-0 items-center justify-center"
                style={{ height: POSTER_WIDTH * 1.5, borderRadius: RADIUS.sm, backgroundColor: 'rgba(0,0,0,0.45)' }}
              >
                <ActivityIndicator size="small" color="#fff" />
              </View>
            )}
            <Text style={{ color: colors.text, ...TYPOGRAPHY.overline, marginTop: SPACING.xs }} numberOfLines={1}>{item.name}</Text>
            {item.year ? <Text style={{ color: colors.textSecondary, fontSize: 10, marginTop: 1, fontFamily: 'Nunito' }}>{item.year}</Text> : null}
          </TouchableOpacity>
          )}
          </MorphSource>
        )}
      />
    </View>
  );
}
