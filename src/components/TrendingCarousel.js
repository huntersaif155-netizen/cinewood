import { tabSwipeGuardProps } from '../services/tabSwipeLock';
import React, { useRef, useEffect, useCallback } from 'react';
import { View, Text, FlatList, StyleSheet, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { Film, Star } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import PressScale from './PressScale';
import { MorphSource } from './CardMorph';

const CARD_WIDTH = 130;
const CARD_GAP = 12;
const AUTO_SCROLL_INTERVAL = 3200;
const RESUME_DELAY = 4500;

// Memoized: HomeScreen re-renders often for unrelated state (unread badge
// count, modal visibility, refresh spinner), without this, every one of
// those re-renders would also re-render this whole horizontal poster list.
function TrendingCarousel({ items, onSelect, loadingId, autoScroll = true }) {
  const colors = useThemeColors();
  const listRef = useRef(null);
  const indexRef = useRef(0);
  const autoTimerRef = useRef(null);
  const resumeTimerRef = useRef(null);

  const startAutoScroll = () => {
    clearInterval(autoTimerRef.current);
    if (!autoScroll || !items || items.length < 2) return;
    autoTimerRef.current = setInterval(() => {
      indexRef.current = (indexRef.current + 1) % items.length;
      listRef.current?.scrollToOffset({
        offset: indexRef.current * (CARD_WIDTH + CARD_GAP),
        animated: true,
      });
    }, AUTO_SCROLL_INTERVAL);
  };

  const pauseAutoScroll = () => {
    clearInterval(autoTimerRef.current);
    clearTimeout(resumeTimerRef.current);
    resumeTimerRef.current = setTimeout(startAutoScroll, RESUME_DELAY);
  };

  useEffect(() => {
    startAutoScroll();
    return () => {
      clearInterval(autoTimerRef.current);
      clearTimeout(resumeTimerRef.current);
    };
  }, [items]);

  // Stable across renders unless the things it actually reads change, so
  // FlatList (and React.memo on the item) don't treat every card as new
  // just because the parent screen re-rendered for unrelated state.
  const renderItem = useCallback(({ item }) => (
    <MorphSource
      style={styles.card}
      box={{ x: 0, y: 0, w: CARD_WIDTH, h: CARD_WIDTH * 1.5 }}
      radius={10}
      poster={item.posterUrl}
      decor={item.tmdbRating != null ? (
        <View style={styles.ratingPill}>
          <Star size={10} color="#FFC145" fill="#FFC145" />
          <Text style={styles.ratingPillText}>{item.tmdbRating}</Text>
        </View>
      ) : null}
    >
    {(open, quick) => (
    <PressScale
      style={styles.card}
      scaleTo={0.95}
      disabled={loadingId === item.tmdbId}
      onLongPress={() => quick(item)}
        delayLongPress={320}
        onPress={() => { Haptics.selectionAsync(); onSelect(item, open); }}
    >
      {item.posterUrl ? (
        <Image
          source={{ uri: item.posterUrl }}
          style={[styles.poster, { backgroundColor: colors.surface }]}
          contentFit="cover"
          transition={150}
          cachePolicy="memory-disk"
        />
      ) : (
        <View style={[styles.poster, styles.posterPlaceholder, { backgroundColor: colors.surface }]}>
          <Film size={26} color={colors.textSecondary} />
        </View>
      )}
      {loadingId === item.tmdbId && (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator color="#fff" />
        </View>
      )}
      {item.tmdbRating != null && (
        <View style={styles.ratingPill}>
          <Star size={10} color="#FFC145" fill="#FFC145" />
          <Text style={styles.ratingPillText}>{item.tmdbRating}</Text>
        </View>
      )}
      <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>{item.name}</Text>
      <Text style={[styles.subtitle, { color: colors.textSecondary }]} numberOfLines={1}>
        {item.mediaType === 'tv' ? 'TV' : 'Movie'}{item.year ? ` · ${item.year}` : ''}
      </Text>
    </PressScale>
    )}
    </MorphSource>
  ), [loadingId, onSelect, colors]);

  if (!items || items.length === 0) return null;

  return (
    <FlatList
      ref={listRef}
      data={items}
      horizontal
      {...tabSwipeGuardProps}
      showsHorizontalScrollIndicator={false}
      keyExtractor={(item) => `${item.mediaType}-${item.tmdbId}`}
      contentContainerStyle={{ gap: CARD_GAP, paddingRight: 16 }}
      onScrollBeginDrag={pauseAutoScroll}
      removeClippedSubviews
      initialNumToRender={6}
      maxToRenderPerBatch={6}
      windowSize={5}
      getItemLayout={(_, index) => ({
        length: CARD_WIDTH + CARD_GAP, offset: (CARD_WIDTH + CARD_GAP) * index, index,
      })}
      renderItem={renderItem}
    />
  );
}

export default React.memo(TrendingCarousel);

const styles = StyleSheet.create({
  card: { width: CARD_WIDTH },
  poster: { width: CARD_WIDTH, height: CARD_WIDTH * 1.5, borderRadius: 10 },
  posterPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  loadingOverlay: {
    position: 'absolute', top: 0, left: 0, width: CARD_WIDTH, height: CARD_WIDTH * 1.5,
    borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center', justifyContent: 'center',
  },
  ratingPill: {
    position: 'absolute', top: 6, right: 6,
    flexDirection: 'row', alignItems: 'center', gap: 2,
    backgroundColor: 'rgba(0,0,0,0.75)', borderRadius: 999,
    paddingHorizontal: 6, paddingVertical: 2,
  },
  ratingPillText: { color: '#fff', ...TYPOGRAPHY.tiny },
  title: { ...TYPOGRAPHY.captionBold, marginTop: 6 },
  subtitle: { fontSize: 11, marginTop: 1, fontFamily: 'Nunito' },
});
