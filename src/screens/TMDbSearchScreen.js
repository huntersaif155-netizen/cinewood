import { tabSwipeGuardProps } from '../services/tabSwipeLock';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View, Text, TextInput, FlatList, Image, TouchableOpacity,
  ActivityIndicator, Alert, Animated, SafeAreaView, Platform, Keyboard, Dimensions,
} from 'react-native';
import { Search, XCircle, Film, Star, Clock, X, User, Layers } from 'lucide-react-native';
// Aliased, this file already imports RN's own `Animated` for its existing
// result-card fade/slide-in; this is reanimated's Animated.View, used only
// for this screen's own slide-down-from-top entrance/exit (the other half
// of the drag-to-search gesture started on HomeScreen).
import ReanimatedAnimated, { useSharedValue, useAnimatedStyle, withTiming, runOnJS } from 'react-native-reanimated';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, SPACING } from '../theme/tokens';
import Buttercup from '../components/Buttercup';
import { MorphSource } from '../components/CardMorph';
import FollowButton from '../components/FollowButton';
import { smartSearch, searchTMDbPeople } from '../services/tmdb';
import { getCinetuneSettings, filterBlockedGenres } from '../services/cinetune';
import { ensureContentDoc, logActivity, followPerson, unfollowPerson, getFollowedPeople } from '../services/db';
import { auth } from '../services/firebase';
import { useIsScreenFocused } from '../hooks/useIsScreenFocused';

const RECENT_SEARCHES_KEY = 'cinewood_recent_searches';
const RECENT_SEARCHES_LIMIT = 8;

function ResultCard({ item, onPress, loading, index, colors }) {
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
      <MorphSource
        box={{ x: 0, y: 0, w: 80, h: 120 }}
        radius={16}
        boxRadius={0}
        poster={item.posterUrl}
        nativeImage
        bg={colors.surface}
        borderColor={colors.border}
      >
      {(open, quick) => (
      <TouchableOpacity
        className="flex-row rounded-2xl border overflow-hidden"
        style={{ backgroundColor: colors.surface, borderColor: colors.surface }}
        onLongPress={() => quick(item)}
        delayLongPress={320}
        onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onPress(open); }}
        activeOpacity={0.8}
        disabled={loading}
      >
        {item.posterUrl ? (
          <Image source={{ uri: item.posterUrl }} style={{ width: 80, height: 120, backgroundColor: colors.bg }} />
        ) : (
          <View className="items-center justify-center" style={{ width: 80, height: 120, backgroundColor: colors.bg }}>
            <Film size={28} color={colors.textSecondary} />
          </View>
        )}
        <View style={{ flex: 1, padding: 14, justifyContent: 'space-between' }}>
          <View className="flex-row items-center flex-wrap gap-2">
            {item.isFranchise ? (
              <View
                className="flex-row items-center rounded-full gap-1"
                style={{ paddingHorizontal: SPACING.sm, paddingVertical: 2, backgroundColor: `${colors.secondary}29` }}
              >
                <Layers size={11} color={colors.secondary} />
                <Text style={{ ...TYPOGRAPHY.overline, color: colors.secondary }}>Franchise</Text>
              </View>
            ) : (
              <View
                className="rounded-full"
                style={{
                  paddingHorizontal: SPACING.sm, paddingVertical: 2,
                  backgroundColor: item.mediaType === 'tv' ? `${colors.tertiary}29` : `${colors.primary}29`,
                }}
              >
                <Text style={{ ...TYPOGRAPHY.overline, color: item.mediaType === 'tv' ? colors.tertiary : colors.primary }}>
                  {item.mediaType === 'tv' ? 'TV' : 'Movie'}
                </Text>
              </View>
            )}
            {item.tmdbRating != null && (
              <View className="flex-row items-center gap-1">
                <Star size={11} color={colors.secondary} fill={colors.secondary} />
                <Text style={{ color: colors.secondary, ...TYPOGRAPHY.captionBold }}>{item.tmdbRating}</Text>
              </View>
            )}
            {item.year ? <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>{item.year}</Text> : null}
          </View>

          <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.text, marginTop: SPACING.xs }} numberOfLines={2}>
            {item.name}
          </Text>

          {item.genres?.length > 0 && (
            <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }} numberOfLines={1}>
              {item.genres.slice(0, 3).join(' · ')}
            </Text>
          )}

          {item.overview ? (
            <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: SPACING.xs, lineHeight: 17 }} numberOfLines={2}>
              {item.overview}
            </Text>
          ) : null}

          {loading && (
            <View style={{ marginTop: SPACING.sm }}>
              <ActivityIndicator size="small" color={colors.primary} />
            </View>
          )}
        </View>
      </TouchableOpacity>
      )}
      </MorphSource>
    </Animated.View>
  );
}

// Shown in place of the results list when the search box is empty and
// there's history to offer, tapping a term re-runs it, the X on a row
// removes just that one, "Clear" wipes the whole list.
function RecentSearches({ terms, onSelect, onRemove, onClearAll, colors }) {
  if (!terms.length) return null;
  return (
    <View style={{ paddingHorizontal: 20, paddingTop: SPACING.md }}>
      <View className="flex-row items-center justify-between" style={{ marginBottom: SPACING.xs }}>
        <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.5 }}>
          Recent Searches
        </Text>
        <TouchableOpacity onPress={onClearAll} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.primary }}>Clear</Text>
        </TouchableOpacity>
      </View>
      {terms.map((term) => (
        <TouchableOpacity
          key={term}
          className="flex-row items-center"
          style={{ paddingVertical: 10 }}
          activeOpacity={0.6}
          onPress={() => onSelect(term)}
        >
          <Clock size={15} color={colors.textSecondary} />
          <Text style={{ flex: 1, marginLeft: 10, ...TYPOGRAPHY.bodySmall, color: colors.text }} numberOfLines={1}>
            {term}
          </Text>
          <TouchableOpacity onPress={() => onRemove(term)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} style={{ padding: 2 }}>
            <X size={15} color={colors.textSecondary} />
          </TouchableOpacity>
        </TouchableOpacity>
      ))}
    </View>
  );
}

export default function TMDbSearchScreen({ navigation }) {
  const colors = useThemeColors();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [people, setPeople] = useState([]);
  const [tab, setTab] = useState('all');
  const [correctedTo, setCorrectedTo] = useState(null);
  const requestRef = useRef(0);
  const [followedPersonIds, setFollowedPersonIds] = useState(new Set());
  const [followBusyId, setFollowBusyId] = useState(null);
  const [searching, setSearching] = useState(false);
  const [loadingId, setLoadingId] = useState(null);
  const [recentSearches, setRecentSearches] = useState([]);
  const debounceRef = useRef(null);
  const inputRef = useRef(null);
  const blockedGenreIdsRef = useRef([]);

  // Slide-down-from-top entrance, and the exact reverse on the way out,
  // the symmetric other half of HomeScreen's drag-to-search gesture, so
  // arriving and leaving read as the same motion in opposite directions,
  // however this screen was actually opened (dragged or just tapped).
  const slideY = useSharedValue(16);
  const slideOpacity = useSharedValue(0);
  const isExitingRef = useRef(false);

  useEffect(() => {
    slideY.value = withTiming(0, { duration: 200 });
    slideOpacity.value = withTiming(1, { duration: 220 });
  }, []);

  useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', (e) => {
      if (isExitingRef.current) return; // already playing the exit, let it through
      e.preventDefault();
      isExitingRef.current = true;
      slideOpacity.value = withTiming(0, { duration: 160 });
      slideY.value = withTiming(16, { duration: 160 }, (finished) => {
        if (finished) runOnJS(navigation.dispatch)(e.data.action);
      });
    });
    return unsubscribe;
  }, [navigation]);

  const slideStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: slideY.value }],
    opacity: slideOpacity.value,
  }));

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

  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    getFollowedPeople(uid)
      .then((list) => setFollowedPersonIds(new Set(list.map((p) => p.personId))))
      .catch(() => {});
  }, []);

  useEffect(() => {
    AsyncStorage.getItem(RECENT_SEARCHES_KEY).then((raw) => {
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setRecentSearches(parsed);
      } catch {
        // corrupt cache, ignore, starts fresh
      }
    });
  }, []);

  const persistRecentSearches = (next) => {
    setRecentSearches(next);
    AsyncStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next)).catch(() => {});
  };

  // Case-insensitively dedupe (moving a repeat to the front instead of
  // leaving a stale copy further down), then cap the list length.
  const saveRecentSearch = useCallback((term) => {
    const trimmed = term.trim();
    if (!trimmed) return;
    setRecentSearches((prev) => {
      const deduped = prev.filter((t) => t.toLowerCase() !== trimmed.toLowerCase());
      const next = [trimmed, ...deduped].slice(0, RECENT_SEARCHES_LIMIT);
      AsyncStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const removeRecentSearch = (term) => {
    persistRecentSearches(recentSearches.filter((t) => t !== term));
  };

  const clearRecentSearches = () => {
    Haptics.selectionAsync();
    persistRecentSearches([]);
  };

  const runSearch = useCallback(async (q) => {
    // Only the newest request may update the screen.
    const request = ++requestRef.current;
    if (!q.trim()) { setResults([]); setCorrectedTo(null); setSearching(false); return; }
    setSearching(true);
    try {
      const found = await smartSearch(q);
      if (request !== requestRef.current) return;
      setResults(filterBlockedGenres(found.results, blockedGenreIdsRef.current));
      setCorrectedTo(found.correctedTo);
    } catch (err) {
      if (request === requestRef.current) Alert.alert('Search failed', err.message);
    } finally {
      if (request === requestRef.current) setSearching(false);
    }
  }, []);

  useEffect(() => {
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => runSearch(query), 300);
    return () => clearTimeout(debounceRef.current);
  }, [query, runSearch]);

  // People are only looked up while their chip is selected.
  useEffect(() => {
    if (tab !== 'people' || !query.trim()) { setPeople([]); return undefined; }
    let active = true;
    const timer = setTimeout(() => {
      searchTMDbPeople(query).then((list) => { if (active) setPeople(list); }).catch(() => {});
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [tab, query]);

  const visible = tab === 'people' ? people
    : tab === 'all' ? results
      : results.filter((r) => (r.isFranchise ? tab === 'movie' : r.mediaType === tab));

  const isFocused = useIsScreenFocused();

  const selectRecentSearch = (term) => {
    Haptics.selectionAsync();
    setQuery(term);
  };

  const handleSelect = async (item, open) => {
    // Tapping a result is "done searching", close the keyboard right
    // away instead of leaving it open over the title page until they
    // manually back out of it.
    Keyboard.dismiss();
    // The person committed to this search by tapping a result, worth
    // remembering even if they never hit the keyboard's search button.
    saveRecentSearch(query);
    if (item.isFranchise) {
      Haptics.selectionAsync();
      navigation.navigate('Franchise', { collectionId: item.collectionId, name: item.name });
      return;
    }
    setLoadingId(item.tmdbId);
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
            type: 'added_content',
            userId: user?.uid,
            userName: user?.displayName || 'Someone',
            contentId: ref.id,
            contentName: item.name,
          });
        }

        return () => {
          if (isFocused.current) navigation.navigate('ContentDetail', { contentId: ref.id, morph: !!open });
        };
      } catch (err) {
        Alert.alert('Failed to add', err.message);
        return null;
      } finally {
        setLoadingId(null);
      }
    };
    if (open) open(work);
    else { const go = await work(); if (go) go(); }
  };

  const openPerson = (person) => {
    Haptics.selectionAsync();
    navigation.navigate('Actor', {
      personId: person.personId, personName: person.name, profileUrl: person.profileUrl, department: person.department,
    });
  };

  const toggleFollowPerson = async (person) => {
    const uid = auth.currentUser?.uid;
    if (!uid || followBusyId) return;
    const personId = String(person.personId);
    const willFollow = !followedPersonIds.has(personId);
    setFollowBusyId(personId);
    setFollowedPersonIds((prev) => {
      const next = new Set(prev);
      willFollow ? next.add(personId) : next.delete(personId);
      return next;
    });
    try {
      if (willFollow) {
        await followPerson(uid, { personId, name: person.name, profileUrl: person.profileUrl, department: person.department });
      } else {
        await unfollowPerson(uid, personId);
      }
    } catch {
      setFollowedPersonIds((prev) => {
        const next = new Set(prev);
        willFollow ? next.delete(personId) : next.add(personId);
        return next;
      });
    } finally {
      setFollowBusyId(null);
    }
  };

  return (
    <ReanimatedAnimated.View style={[{ flex: 1 }, slideStyle]}>
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ paddingHorizontal: 20, paddingTop: SPACING.sm, paddingBottom: SPACING.sm }}>
        <View
          className="flex-row items-center gap-2 rounded-full border"
          style={{ backgroundColor: colors.surface, borderColor: colors.surface, paddingHorizontal: 14, paddingVertical: Platform?.OS === 'ios' ? 10 : 6 }}
        >
          <Search size={17} color={colors.textSecondary} style={{ marginLeft: 2 }} />
          <TextInput
            ref={inputRef}
            style={{ flex: 1, fontSize: 15, color: colors.text, fontFamily: 'Nunito' }}
            placeholder="Movies, TV shows…"
            placeholderTextColor={colors.textSecondary}
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => saveRecentSearch(query)}
            autoFocus
            returnKeyType="search"
            clearButtonMode="while-editing"
          />
          {searching ? (
            <ActivityIndicator size="small" color={colors.primary} style={{ marginRight: SPACING.xs }} />
          ) : query.length > 0 ? (
            <TouchableOpacity onPress={() => setQuery('')} style={{ padding: SPACING.xs }}>
              <XCircle size={16} color={colors.textSecondary} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {!!query.trim() && (
        <View style={{ flexDirection: 'row', gap: SPACING.sm, paddingHorizontal: 20, paddingBottom: SPACING.xs }}>
          {[['all', 'All'], ['movie', 'Movies'], ['tv', 'Shows'], ['people', 'People']].map(([key, label]) => (
            <TouchableOpacity
              key={key}
              onPress={() => { Haptics.selectionAsync(); setTab(key); }}
              accessibilityState={{ selected: tab === key }}
              style={{ minHeight: 36, paddingHorizontal: 16, borderRadius: 18, justifyContent: 'center', backgroundColor: tab === key ? colors.primary : colors.surface }}
            >
              <Text style={{ ...TYPOGRAPHY.bodySmallBold, color: tab === key ? colors.bg : colors.textSecondary }}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {!query.trim() && recentSearches.length > 0 ? (
        <RecentSearches
          terms={recentSearches}
          onSelect={selectRecentSearch}
          onRemove={removeRecentSearch}
          onClearAll={clearRecentSearches}
          colors={colors}
        />
      ) : (
        <FlatList
          data={visible}
          keyboardDismissMode="on-drag"
          keyExtractor={(item) => String(item.tmdbId || item.personId)}
          contentContainerStyle={{ padding: 20, gap: SPACING.md }}
          ListHeaderComponent={correctedTo && tab !== 'people' ? (
            <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.textSecondary }}>
              Showing results for <Text style={{ color: colors.primary, fontFamily: 'Nunito-Bold' }}>{correctedTo}</Text>
            </Text>
          ) : null}
          renderItem={({ item, index }) => (item.personId ? (
            <TouchableOpacity onPress={() => openPerson(item)} style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.md, minHeight: 64 }}>
              {item.profileUrl ? (
                <Image source={{ uri: item.profileUrl }} style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: colors.surface }} />
              ) : (
                <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }}>
                  <User size={22} color={colors.textSecondary} />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.text }} numberOfLines={1}>{item.name}</Text>
                <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>{item.department}</Text>
              </View>
              <FollowButton size="sm" isFollowing={followedPersonIds.has(String(item.personId))} busy={followBusyId === String(item.personId)} onToggle={() => toggleFollowPerson(item)} />
            </TouchableOpacity>
          ) : (
            <ResultCard
              item={item}
              index={index}
              colors={colors}
              onPress={(open) => handleSelect(item, open)}
              loading={loadingId === item.tmdbId}
            />
          ))}
          ListEmptyComponent={
            !searching && query.trim() ? (
              <View style={{ alignItems: 'center', marginTop: SPACING.xl }}>
                <Buttercup size={64} pose="sleepy" />
                <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, textAlign: 'center', marginTop: SPACING.sm }}>
                  No results for "{query}".
                </Text>
              </View>
            ) : !query.trim() ? (
              <View className="items-center" style={{ paddingTop: 64 }}>
                <Film size={52} color={colors.border} />
                <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: SPACING.md, textAlign: 'center', lineHeight: 20 }}>
                  Search any movie or TV show.{'\n'}Tap a result to add it and rate it.
                </Text>
              </View>
            ) : null
          }
          keyboardShouldPersistTaps="handled"
        />
      )}
    </SafeAreaView>
    </ReanimatedAnimated.View>
  );
}
