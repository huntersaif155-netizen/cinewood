import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { View, Text, ActivityIndicator, TouchableOpacity, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Star } from 'lucide-react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import TrendingCarousel from './TrendingCarousel';
import CollectionsCarousel from './CollectionsCarousel';
import PressScale from './PressScale';
import { SkeletonBlock } from './Skeleton';
import { useLiteMode } from '../services/performance';
import { createFeed, loadTaste } from '../services/exploreFeed';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, SPACING } from '../theme/tokens';
import { auth } from '../services/firebase';

const CACHE_KEY = 'explore_feed_snapshot';
const STALE_MS = 20 * 60 * 1000;
const MAX_SHELVES = 40;

function Spotlight({ item, label, onPress }) {
  return (
    <PressScale scaleTo={0.97} onPress={onPress} style={styles.spotlight} accessibilityRole="button" accessibilityLabel={`Spotlight: ${item.name}`}>
      <Image source={{ uri: item.backdropUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} />
      <LinearGradient colors={['transparent', 'rgba(0,0,0,0.88)']} locations={[0.35, 1]} style={StyleSheet.absoluteFill} />
      <View style={styles.spotlightText}>
        <Text style={{ ...TYPOGRAPHY.captionBold, color: 'rgba(255,255,255,0.75)' }} numberOfLines={1}>{label}</Text>
        <Text style={{ fontFamily: 'Fredoka-SemiBold', fontSize: 22, color: '#fff' }} numberOfLines={1}>{item.name}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          {item.tmdbRating != null && <Star size={12} color="#FFC145" fill="#FFC145" />}
          <Text style={{ ...TYPOGRAPHY.caption, color: '#fff' }} numberOfLines={1}>
            {[item.tmdbRating, item.year, item.genres?.[0]].filter(Boolean).join(' · ')}
          </Text>
        </View>
      </View>
    </PressScale>
  );
}

// One shelf. Once it is far off screen it becomes an empty box of the same
// height, so a long scroll never keeps hundreds of posters in memory.
const Shelf = React.memo(function Shelf({ shelf, index, hidden, height, onMeasure, onSelect, loadingId, navigation }) {
  const colors = useThemeColors();
  const spot = index % 3 === 0 ? shelf.items.find((x) => x.backdropUrl) : null;
  const items = useMemo(() => (spot ? shelf.items.filter((x) => x !== spot) : shelf.items), [shelf, spot]);
  return (
    <Animated.View
      entering={FadeInDown.duration(280)}
      style={[{ paddingTop: SPACING.lg }, hidden && { height }]}
      onLayout={(e) => onMeasure(shelf.id, e.nativeEvent.layout)}
    >
      {hidden ? null : (
        <>
          {spot ? (
            <Spotlight item={spot} label={shelf.title} onPress={() => { Haptics.selectionAsync(); onSelect(spot); }} />
          ) : null}
          <View style={{ paddingHorizontal: SPACING.base }}>
            <Text style={{ ...TYPOGRAPHY.title, color: colors.text, marginBottom: SPACING.sm }} numberOfLines={1}>{shelf.title}</Text>
            <TrendingCarousel items={items} onSelect={onSelect} loadingId={loadingId} autoScroll={false} />
          </View>
          {index === 1 ? <CollectionsCarousel navigation={navigation} /> : null}
        </>
      )}
    </Animated.View>
  );
});

function ExploreFeed({ navigation, onSelect, loadingId, blockedGenreIds }, ref) {
  const colors = useThemeColors();
  const [shelves, setShelves] = useState([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const session = useRef(null);
  const tasteRef = useRef(null);
  const busy = useRef(false);
  const run = useRef(0); // newer refreshes make older results irrelevant
  const loadedAt = useRef(0);
  const done = useRef(false);
  const lite = useLiteMode();
  const layouts = useRef({});
  const top = useRef(0); // where the feed starts inside the scroll view
  const [hidden, setHidden] = useState({});
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;
  const select = useCallback((item, open) => selectRef.current(item, open), []);
  const onMeasure = useCallback((id, { y, height }) => { layouts.current[id] = { y, height }; }, []);

  const onScroll = useCallback((scrollY, viewport) => {
    const margin = viewport * (lite ? 0.5 : 1);
    const next = {};
    Object.entries(layouts.current).forEach(([id, l]) => {
      const start = top.current + l.y;
      if (start + l.height < scrollY - margin || start > scrollY + viewport + margin) next[id] = true;
    });
    setHidden((prev) => (Object.keys(prev).join() === Object.keys(next).join() ? prev : next));
  }, [lite]);
  const blockedKey = (blockedGenreIds || []).join(',');

  const refresh = useCallback(async () => {
    const mine = (run.current += 1);
    busy.current = true;
    setFailed(false);
    try {
      const uid = auth.currentUser?.uid;
      if (!tasteRef.current) tasteRef.current = await loadTaste(uid);
      const next = await createFeed(tasteRef.current, blockedGenreIds);
      const batch = await next.next();
      if (mine !== run.current) return;
      if (!batch.shelves.length) throw new Error('empty');
      session.current = next;
      layouts.current = {};
      setHidden({});
      done.current = batch.done;
      loadedAt.current = Date.now();
      setShelves(batch.shelves);
      AsyncStorage.setItem(CACHE_KEY, JSON.stringify(batch.shelves)).catch(() => {});
    } catch {
      if (mine === run.current) setFailed(true);
    } finally {
      if (mine === run.current) busy.current = false;
    }
  }, [blockedKey]);

  const loadMore = useCallback(async () => {
    if (busy.current || done.current || !session.current || shelves.length >= MAX_SHELVES) return;
    const mine = run.current;
    busy.current = true;
    setLoadingMore(true);
    try {
      const batch = await session.current.next();
      if (mine !== run.current) return;
      done.current = batch.done;
      setShelves((prev) => [...prev, ...batch.shelves]);
    } finally {
      if (mine === run.current) busy.current = false;
      setLoadingMore(false);
    }
  }, [shelves.length]);

  // A pull refresh also re-reads taste, so new ratings count straight away.
  useImperativeHandle(ref, () => ({
    refresh: () => { tasteRef.current = null; return refresh(); },
    refreshIfStale: () => { if (loadedAt.current && Date.now() - loadedAt.current > STALE_MS) refresh(); },
    loadMore,
    onScroll,
  }), [refresh, loadMore, onScroll]);

  useEffect(() => {
    AsyncStorage.getItem(CACHE_KEY).then((raw) => {
      if (raw && !loadedAt.current) setShelves(JSON.parse(raw));
    }).catch(() => {});
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  if (!shelves.length) {
    return (
      <View style={{ paddingHorizontal: SPACING.base, marginTop: SPACING.md }}>
        {failed ? (
          <TouchableOpacity onPress={refresh} style={{ alignItems: 'center', paddingVertical: SPACING.xl }}>
            <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.primary }}>Couldn't load. Tap to try again</Text>
          </TouchableOpacity>
        ) : (
          <>
            <SkeletonBlock width="100%" height={200} radius={20} style={{ marginBottom: 20 }} />
            <SkeletonBlock width={160} height={18} radius={6} style={{ marginBottom: 12 }} />
            <SkeletonBlock width="100%" height={195} radius={10} />
          </>
        )}
      </View>
    );
  }

  return (
    <View onLayout={(e) => { top.current = e.nativeEvent.layout.y; }}>
      {shelves.map((shelf, index) => (
        <Shelf
          key={shelf.id}
          shelf={shelf}
          index={index}
          hidden={!!hidden[shelf.id]}
          height={layouts.current[shelf.id]?.height}
          onMeasure={onMeasure}
          onSelect={select}
          loadingId={shelf.items.some((x) => x.tmdbId === loadingId) ? loadingId : null}
          navigation={navigation}
        />
      ))}
      {loadingMore ? <ActivityIndicator color={colors.primary} style={{ marginTop: SPACING.lg }} /> : null}
    </View>
  );
}

export default forwardRef(ExploreFeed);

const styles = StyleSheet.create({
  spotlight: { height: 200, marginHorizontal: SPACING.base, marginBottom: SPACING.lg, borderRadius: 20, overflow: 'hidden', backgroundColor: '#222' },
  spotlightText: { position: 'absolute', left: 16, right: 16, bottom: 14, gap: 2 },
});
