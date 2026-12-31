import React, { useState, useEffect, useRef } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, TextInput,
  ActivityIndicator, Modal, Alert, RefreshControl, Animated, StyleSheet,
} from 'react-native';
import { SlidersHorizontal, SlidersVertical, X, Check, Search, Sparkles, ChevronRight } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { BlurView } from 'expo-blur';
import { useThemeColors } from '../theme/palette';
import { useTheme } from '../theme/ThemeContext';
import { shadow, TYPOGRAPHY, SPACING } from '../theme/tokens';
import { ALL_GENRES, SORT_OPTIONS, genreIdForName } from '../services/tmdb';
import { getCinetuneSettings } from '../services/cinetune';
import { ensureContentDoc, logActivity, getUserProfile } from '../services/db';
import Buttercup from '../components/Buttercup';
import { auth } from '../services/firebase';
import { useLiteMode } from '../services/performance';
import ExploreFeed from '../components/ExploreFeed';
import { Frosted } from '../components/Frostlight';
import { SearchMorphSource } from '../components/SearchMorph';
import { useIsFocused } from '@react-navigation/native';
import { useIsScreenFocused } from '../hooks/useIsScreenFocused';
// Needed now that ExploreHome renders with headerShown: false (removing
// the native header's "Explore" title bar), without this, content
// would sit flush under the status bar / notch since there's no longer
// a header claiming that space.
import { SafeAreaView } from 'react-native-safe-area-context';

// Last known "has the user crossed the 3-use threshold" flag, cached
// locally so the Cfinder banner below renders at its final size on the
// very first frame instead of always starting from the "new user" big
// state and popping to small once the profile read comes back, that
// pop was the visible glitch. Once true, it's true forever, so this only
// ever needs to move one direction.
const CFINDER_FAMILIAR_CACHE_KEY = 'cfinder_banner_familiar';

export default function ExploreScreen({ navigation }) {
  const colors = useThemeColors();
  const { scheme } = useTheme();
  const [selectId, setSelectId] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const feedRef = useRef(null);
  const lite = useLiteMode();

  const [filtersVisible, setFiltersVisible] = useState(false);
  const [selectedGenres, setSelectedGenres] = useState([]);
  const [year, setYear] = useState('');
  const [minRating, setMinRating] = useState('');
  const [language, setLanguage] = useState('');
  const [sortBy, setSortBy] = useState('popularity.desc');

  // null = "don't know yet" (nothing cached, first launch ever), the
  // banner stays hidden for that one frame rather than guessing, since
  // guessing wrong is exactly the glitch this replaces. Everything after
  // the first launch resolves this synchronously from cache below.
  const [cfinderIsFamiliar, setCfinderIsFamiliar] = useState(null);

  useEffect(() => {
    AsyncStorage.getItem(CFINDER_FAMILIAR_CACHE_KEY).then((raw) => {
      if (raw === 'true') setCfinderIsFamiliar(true);
      else if (cfinderIsFamiliar === null) setCfinderIsFamiliar(false);
    }).catch(() => setCfinderIsFamiliar((prev) => (prev === null ? false : prev)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Slow, occasional shimmer sweep across the banner (not a hint, it's
  // decorative "this is alive" motion, see Option A from the mockups),
  // loops with a long pause between sweeps rather than constantly, so it
  // reads as a premium detail, not a distraction.
  const shimmerX = useRef(new Animated.Value(-1)).current;

  // Cinetune's blocked genres (services/cinetune.js), kept in a ref
  // alongside the state so async callbacks (called from a couple of places,
  // not always freshly re-created) always reads the current value rather
  // than whatever was in scope when it was defined.
  const [blockedGenreIds, setBlockedGenreIds] = useState([]);
  const blockedGenreIdsRef = useRef([]);
  useEffect(() => { blockedGenreIdsRef.current = blockedGenreIds; }, [blockedGenreIds]);

  // One-time pre-check of the filter's genre chips from onboarding's
  // picks, best-effort name matching against TMDb's genre vocabulary
  // (a different, more granular list than the app's own GENRES), so any
  // that don't map cleanly (e.g. "Biography", which TMDb doesn't have)
  // are just silently skipped rather than causing an error.
  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    getUserProfile(uid).then((profile) => {
      const preferred = profile?.preferredGenres;
      if (preferred?.length) {
        const ids = preferred.map((name) => genreIdForName(name)).filter(Boolean);
        if (ids.length) setSelectedGenres(ids);
      }
      // Same read, no extra cost, badgeStats.cfinderUsesTotal (already
      // tracked by recordCfinderUse in services/badges.js) decides which
      // version of the Cfinder banner shows below: the first few times,
      // it explains what the feature does; after that, someone who's
      // already used it three times doesn't need the pitch anymore, just
      // a tight, premium way back in. This is the source of truth, the
      // AsyncStorage flag above is only a same-session/first-paint guess
      // to avoid a flash; this always wins once it resolves.
      const familiar = (profile?.badgeStats?.cfinderUsesTotal || 0) >= 3;
      setCfinderIsFamiliar(familiar);
      if (familiar) AsyncStorage.setItem(CFINDER_FAMILIAR_CACHE_KEY, 'true').catch(() => {});
      // The feed reloads itself when the blocked list changes.
      setBlockedGenreIds(profile?.cinetune?.blockedGenreIds || []);
    }).catch(() => {});
  }, []);

  const onRefresh = async () => {
    setRefreshing(true);
    Haptics.selectionAsync();
    await feedRef.current?.refresh();
    setRefreshing(false);
  };

  const toggleGenre = (id) => {
    setSelectedGenres((prev) => (prev.includes(id) ? prev.filter((g) => g !== id) : [...prev, id]));
  };

  const applyFilters = () => {
    setFiltersVisible(false);
    navigation.navigate('ExploreCategory', {
      filterLabel: 'Custom',
      customFilters: {
        genres: selectedGenres,
        year: year ? Number(year) : undefined,
        minRating: minRating ? Number(minRating) : undefined,
        sortBy, language: language || undefined,
      },
    });
  };

  const isFocused = useIsScreenFocused();
  const focused = useIsFocused(); // a real value, so effects re-run on tab changes

  useEffect(() => {
    if (lite || !focused) return undefined;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(shimmerX, { toValue: 1, duration: 1400, useNativeDriver: true }),
        Animated.delay(2600),
        Animated.timing(shimmerX, { toValue: -1, duration: 0, useNativeDriver: true }),
        Animated.delay(400),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [shimmerX, lite, focused]);

  // Re-sync Cinetune settings on regaining focus (not just on mount),
  // otherwise blocking a genre in Cinetune and coming straight back here
  // wouldn't be reflected until the next full remount of this screen.
  const cinetuneLoadedOnceRef = useRef(false);
  useEffect(() => {
    if (!focused) return;
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    if (!cinetuneLoadedOnceRef.current) { cinetuneLoadedOnceRef.current = true; return; } // covered by the profile-fetch effect above on first mount
    getCinetuneSettings(uid).then((s) => {
      const blocked = s.blockedGenreIds || [];
      setBlockedGenreIds((prev) => (prev.join() === blocked.join() ? prev : blocked));
      feedRef.current?.refreshIfStale();
    }).catch(() => {});
  }, [focused]);

  const handleSelect = async (item, open) => {
    setSelectId(item.tmdbId);
    // Resolves to the function that performs the navigation (or null on
    // failure). With `open`, this runs in parallel with the morph animation.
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
    <SafeAreaView edges={['top']} className="flex-1" style={{ backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 60 }}
        scrollEventThrottle={200}
        onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
          feedRef.current?.onScroll(contentOffset.y, layoutMeasurement.height);
          if (contentSize.height - contentOffset.y - layoutMeasurement.height < 900) feedRef.current?.loadMore();
        }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
        }
      >
        {/* Title row, filter icon, and search bar all now scroll away with
            the rest of the content, previously kept in a fixed View
            outside the ScrollView (same reason the Cfinder banner was
            pinned: a preceding sibling can't move because of a later
            sibling's internal scroll), which ate a large, fixed chunk of
            vertical space on every screen regardless of scroll position. */}
        <View className="flex-row justify-between items-center px-4 pt-2 pb-2">
          {/* Cinetune (services/cinetune.js), moved out of the Filters
              sheet's three-dot menu and into a real, visible button here,
              left of the filter icon that opens the genre chips. */}
          <TouchableOpacity
            className="flex-row items-center rounded-full border"
            style={[
              { backgroundColor: colors.surface, borderColor: colors.surface, paddingVertical: 7, paddingHorizontal: SPACING.md, gap: 6 },
              null,
            ]}
            onPress={() => { Haptics.selectionAsync(); navigation.navigate('Cinetune'); }}
          >
            <SlidersVertical size={15} color={colors.primary} />
            {/* Custom-font text sitting flush against a rounded+bordered
                pill gets its last glyph clipped on some Android builds,
                the native layout box comes out a hair narrower than what
                Nunito-Bold actually renders. A couple px of right padding
                gives it room without visibly changing the pill. */}
            <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.text, paddingRight: 2 }}>Cinetune</Text>
          </TouchableOpacity>
          <TouchableOpacity
            className="w-9 h-9 rounded-full border items-center justify-center"
            style={[{ backgroundColor: colors.surface, borderColor: colors.surface }, null]}
            onPress={() => { Haptics.selectionAsync(); setFiltersVisible(true); }}
          >
            <SlidersHorizontal size={17} color={colors.primary} />
          </TouchableOpacity>
        </View>

        {/* The tab literally called "Explore" had no search entry point at
            all before this, search only lived on Home. This is the
            expected first move on a discovery screen, so it goes right
            under the header, not buried behind a filter icon. */}
        <SearchMorphSource placeholder="Search movies & shows…" style={{ marginHorizontal: 16, marginBottom: 8 }}>
          {(open) => (
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => { Haptics.selectionAsync(); open(() => navigation.navigate('TMDbSearch')); }}
              className="flex-row items-center px-4 rounded-full border"
              style={{ backgroundColor: colors.surface, borderColor: colors.surface, height: 44 }}
            >
              <Search size={17} color={colors.textSecondary} />
              <Text style={{ marginLeft: 10, ...TYPOGRAPHY.bodySmall, color: colors.textSecondary }}>
                Search movies & shows…
              </Text>
              <Frosted radius={26} depth={6} seed={4} />
            </TouchableOpacity>
          )}
        </SearchMorphSource>

        {/* Cfinder, the "narrow it down for me" entry point, deliberately
            placed above the category rows since it's a different kind of
            discovery (a guided flow, not a lookup). Explains itself for
            the first few uses (a first-time visitor has no idea what
            "Cfinder" means); after cfinderUsesTotal reaches 3, someone who
            already knows what it does doesn't need the pitch repeated
            every time they open Explore, the banner drops the headline/
            subtext entirely and condenses to a tight branded pill.

            Fully theme-derived, not hardcoded dark colors, the base
            gradient runs between colors.surface and colors.bg (so it's
            already the right lightness for the active light/dark mode
            and palette before anything else is layered on), a real
            BlurView gives it actual glass (not just a translucent color),
            and text uses colors.text/textSecondary, which every palette
            already guarantees is legible against colors.bg, and this
            card's tint sits close to bg by design, so contrast holds up
            across every theme instead of assuming white text always
            works. Color only shows up as an accent: the glow behind the
            icon and the border ring both pull from colors.primary. */}
        {cfinderIsFamiliar !== null && (
        <TouchableOpacity
          activeOpacity={0.88}
          onPress={() => { Haptics.selectionAsync(); navigation.navigate('Cfinder'); }}
          style={{ marginHorizontal: SPACING.base, marginTop: SPACING.xs, marginBottom: SPACING.md }}
        >
          <View
            style={{
              borderRadius: cfinderIsFamiliar ? 16 : 20,
              overflow: 'hidden',
              borderWidth: 1,
              borderColor: `${colors.primary}40`,
            }}
          >
            <LinearGradient
              colors={[colors.surface, colors.bg]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={{
                flexDirection: 'row', alignItems: 'center', gap: SPACING.md,
                paddingVertical: cfinderIsFamiliar ? 12 : 18,
                paddingHorizontal: cfinderIsFamiliar ? 14 : 18,
              }}
            >
              {/* Real glass, not just a translucent color, blurs
                  whatever's actually behind this card (the screen content
                  scrolling underneath), same BlurView already used for
                  ContentDetailScreen's lightbox elsewhere in the app. */}
              {lite ? null : (
              <BlurView
                  intensity={scheme === 'dark' ? 35 : 55}
                  tint={scheme === 'dark' ? 'dark' : 'light'}
                  style={StyleSheet.absoluteFill}
                />
              )}

              {/* Soft glow behind the icon, approximates a blurred radial
                  glow with a large, low-opacity circle rather than a real
                  blur, cheaper and good enough at this size. Color comes
                  from the theme's own primary, so it's on-brand for
                  whichever palette is active. */}
              <View
                pointerEvents="none"
                style={{
                  position: 'absolute', top: -30, right: -20,
                  width: 140, height: 140, borderRadius: 70,
                  backgroundColor: `${colors.primary}30`,
                }}
              />
              {/* Shimmer sweep */}
              <Animated.View
                pointerEvents="none"
                style={{
                  position: 'absolute', top: 0, bottom: 0, width: '55%',
                  transform: [{
                    translateX: shimmerX.interpolate({ inputRange: [-1, 1], outputRange: [-260, 260] }),
                  }],
                }}
              >
                <LinearGradient
                  colors={['transparent', `${colors.text}1A`, 'transparent']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={{ flex: 1 }}
                />
              </Animated.View>

              <View
                style={{
                  width: cfinderIsFamiliar ? 36 : 48, height: cfinderIsFamiliar ? 36 : 48,
                  borderRadius: cfinderIsFamiliar ? 12 : 16,
                  alignItems: 'center', justifyContent: 'center',
                  backgroundColor: `${colors.primary}1F`,
                  borderWidth: 1, borderColor: `${colors.primary}40`,
                }}
              >
                <Buttercup size={cfinderIsFamiliar ? 30 : 44} pose="pointing" animated={false} />
              </View>

              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Sparkles size={cfinderIsFamiliar ? 12 : 13} color={colors.primary} />
                  <Text style={{ ...TYPOGRAPHY.overline, color: colors.primary, fontSize: cfinderIsFamiliar ? 10 : 11 }}>
                    Cinewood Cfinder
                  </Text>
                </View>
                {!cfinderIsFamiliar && (
                  <>
                    <Text style={{ color: colors.text, ...TYPOGRAPHY.headingXS, marginTop: 3 }}>
                      Not sure what to watch tonight?
                    </Text>
                    <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, marginTop: 3 }}>
                      Answer a few questions, get your picks
                    </Text>
                  </>
                )}
              </View>
              <ChevronRight size={cfinderIsFamiliar ? 18 : 20} color={colors.textSecondary} />
            </LinearGradient>
          </View>
        </TouchableOpacity>
        )}

        <ExploreFeed
          ref={feedRef}
          navigation={navigation}
          onSelect={handleSelect}
          loadingId={selectId}
          blockedGenreIds={blockedGenreIds}
        />
      </ScrollView>

      {/* Advanced filters modal */}
      <Modal visible={filtersVisible} transparent animationType="slide" onRequestClose={() => setFiltersVisible(false)}>
        <View className="flex-1 justify-end" style={{ backgroundColor: 'rgba(0,0,0,0.6)' }}>
          <View className="rounded-t-3xl p-5" style={{ backgroundColor: colors.surface, maxHeight: '85%' }}>
            <View className="flex-row justify-between items-center mb-4">
              <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text }}>Filters</Text>
              <TouchableOpacity onPress={() => setFiltersVisible(false)}>
                <X size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: '75%' }}>
              <Text style={{ color: colors.text, ...TYPOGRAPHY.captionBold, marginTop: SPACING.base, marginBottom: SPACING.sm }}>Genre</Text>
              <View className="flex-row flex-wrap gap-2">
                {ALL_GENRES.map((g) => {
                  const active = selectedGenres.includes(g.id);
                  return (
                    <TouchableOpacity
                      key={g.id}
                      className="rounded-full border"
                      style={{
                        paddingVertical: 6, paddingHorizontal: SPACING.md,
                        backgroundColor: active ? `${colors.primary}29` : colors.bg,
                        borderColor: active ? colors.primary : colors.border,
                      }}
                      onPress={() => toggleGenre(g.id)}
                    >
                      <Text style={{ color: active ? colors.primary : colors.textSecondary, ...(active ? TYPOGRAPHY.captionBold : TYPOGRAPHY.caption) }}>
                        {g.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={{ color: colors.text, ...TYPOGRAPHY.captionBold, marginTop: SPACING.base, marginBottom: SPACING.sm }}>Year</Text>
              <TextInput
                className="rounded-xl border p-3.5"
                style={{ backgroundColor: colors.bg, borderColor: colors.separator, color: colors.text, fontFamily: 'Nunito' }}
                placeholder="e.g. 2023"
                placeholderTextColor={colors.textSecondary}
                keyboardType="number-pad"
                value={year}
                onChangeText={setYear}
              />

              <Text style={{ color: colors.text, ...TYPOGRAPHY.captionBold, marginTop: SPACING.base, marginBottom: SPACING.sm }}>Minimum Rating (0-10)</Text>
              <TextInput
                className="rounded-xl border p-3.5"
                style={{ backgroundColor: colors.bg, borderColor: colors.separator, color: colors.text, fontFamily: 'Nunito' }}
                placeholder="e.g. 7"
                placeholderTextColor={colors.textSecondary}
                keyboardType="numeric"
                value={minRating}
                onChangeText={setMinRating}
              />

              <Text style={{ color: colors.text, ...TYPOGRAPHY.captionBold, marginTop: SPACING.base, marginBottom: SPACING.sm }}>Original Language (code)</Text>
              <TextInput
                className="rounded-xl border p-3.5"
                style={{ backgroundColor: colors.bg, borderColor: colors.separator, color: colors.text, fontFamily: 'Nunito' }}
                placeholder="e.g. en, ko, ja, hi"
                placeholderTextColor={colors.textSecondary}
                autoCapitalize="none"
                value={language}
                onChangeText={setLanguage}
              />

              <Text style={{ color: colors.text, ...TYPOGRAPHY.captionBold, marginTop: SPACING.base, marginBottom: SPACING.sm }}>Sort By</Text>
              {SORT_OPTIONS.map((opt) => (
                <TouchableOpacity
                  key={opt.value}
                  className="flex-row justify-between items-center py-2.5 border-b"
                  style={{ borderColor: colors.border }}
                  onPress={() => setSortBy(opt.value)}
                >
                  <Text style={{ color: sortBy === opt.value ? colors.text : colors.textSecondary, fontFamily: 'Nunito' }}>
                    {opt.label}
                  </Text>
                  {sortBy === opt.value && <Check size={16} color={colors.primary} />}
                </TouchableOpacity>
              ))}
            </ScrollView>

            <View style={{ marginTop: 20 }}>
              <TouchableOpacity
                className="items-center py-3.5 rounded-xl"
                style={[{ backgroundColor: colors.primary }, null]}
                onPress={applyFilters}
              >
                <Text style={{ color: '#fff', ...TYPOGRAPHY.button }}>Apply Filters</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
