import { tabSwipeGuardProps } from '../services/tabSwipeLock';
import React from 'react';
import { View, Text, FlatList, TouchableOpacity, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { Film } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import RatingBadge from './RatingBadge';

function timeAgo(ts) {
  if (!ts?.toDate) return '';
  const diffMs = Date.now() - ts.toDate().getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

const CARD_WIDTH = 130;
const CARD_GAP = 12;

// Memoized, HomeScreen re-renders for unrelated state (badge counts, modal
// visibility) shouldn't force this row to re-render too.
function FriendsRatedRow({ items, onSelect, onLongPress }) {
  const colors = useThemeColors();
  if (!items || items.length === 0) return null;

  return (
    <FlatList
      data={items}
      horizontal
      {...tabSwipeGuardProps}
      showsHorizontalScrollIndicator={false}
      keyExtractor={(item) => item.id}
      contentContainerStyle={{ gap: CARD_GAP, paddingRight: 16 }}
      removeClippedSubviews
      initialNumToRender={6}
      maxToRenderPerBatch={6}
      windowSize={5}
      getItemLayout={(_, index) => ({
        length: CARD_WIDTH + CARD_GAP, offset: (CARD_WIDTH + CARD_GAP) * index, index,
      })}
      renderItem={({ item }) => (
        <TouchableOpacity
          style={styles.card}
          activeOpacity={0.85}
          onPress={() => { Haptics.selectionAsync(); onSelect(item); }}
          onLongPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); onLongPress(item); }}
          delayLongPress={350}
        >
          {item.thumbnailUrl ? (
            <Image
              source={{ uri: item.thumbnailUrl }}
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
          {item.lastStars != null && (
            <View style={styles.badgeWrap}>
              <RatingBadge rating={item.lastStars} size="sm" />
            </View>
          )}
          <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>{item.name}</Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]} numberOfLines={1}>
            Rated by {item.lastRatedBy}{item.lastRatedAt ? ` · ${timeAgo(item.lastRatedAt)}` : ''}
          </Text>
        </TouchableOpacity>
      )}
    />
  );
}

export default React.memo(FriendsRatedRow);

const styles = StyleSheet.create({
  card: { width: CARD_WIDTH },
  poster: { width: CARD_WIDTH, height: CARD_WIDTH * 1.5, borderRadius: 10 },
  posterPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  badgeWrap: { position: 'absolute', top: 6, right: 6 },
  title: { ...TYPOGRAPHY.captionBold, marginTop: 6 },
  subtitle: { fontSize: 11, marginTop: 1, fontFamily: 'Nunito' },
});
