import { tabSwipeGuardProps } from '../services/tabSwipeLock';
import React from 'react';
import { View, Text, FlatList, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { Film } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { SPACING, RADIUS, TYPOGRAPHY } from '../theme/tokens';
import RatingBadge from './RatingBadge';
import PressScale from './PressScale';

const CARD_WIDTH = 128;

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

function initialOf(name) {
  return (name || '?').trim().charAt(0).toUpperCase() || '?';
}

/**
 * Home's friends section, was a vertical list, which meant an active
 * friend group's activity pushed the rest of Home down and turned this
 * into a scroll-heavy diary instead of a quick "what did people watch"
 * glance. Now a horizontal carousel, same shelf language as the poster
 * rows elsewhere on Home, but the card keeps the "who rated what" story
 * readable, poster with a small rater avatar overlaid, name below.
 */
function FriendsActivityFeed({ items, onSelect, onLongPress }) {
  const colors = useThemeColors();
  if (!items || items.length === 0) return null;

  return (
    <FlatList
      horizontal
      {...tabSwipeGuardProps}
      data={items}
      keyExtractor={(item) => item.id}
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.listContent}
      renderItem={({ item }) => (
        <PressScale
          style={styles.card}
          scaleTo={0.95}
          onPress={() => { Haptics.selectionAsync(); onSelect(item); }}
          onLongPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); onLongPress(item); }}
          delayLongPress={350}
        >
          <View style={styles.posterWrap}>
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
                <Film size={22} color={colors.textSecondary} />
              </View>
            )}
            <View style={[styles.raterAvatar, { backgroundColor: `${colors.primary}E6`, borderColor: colors.bg }]}>
              {item.lastRatedByPhoto ? (
                <Image source={{ uri: item.lastRatedByPhoto }} style={styles.raterAvatarImg} contentFit="cover" />
              ) : (
                <Text style={styles.raterAvatarText}>{initialOf(item.lastRatedBy)}</Text>
              )}
            </View>
            {item.lastStars != null && (
              <View style={styles.badgeWrap}>
                <RatingBadge rating={item.lastStars} size="sm" />
              </View>
            )}
          </View>

          <Text style={{ color: colors.text, ...TYPOGRAPHY.caption, marginTop: 6 }} numberOfLines={2}>
            <Text style={{ fontFamily: 'Nunito-Bold' }}>{item.lastRatedBy}</Text> rated <Text style={{ fontFamily: 'Nunito-Bold' }}>{item.name}</Text>
          </Text>
          {item.lastRatedAt && (
            <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.micro, marginTop: 2 }}>{timeAgo(item.lastRatedAt)}</Text>
          )}
        </PressScale>
      )}
    />
  );
}

export default React.memo(FriendsActivityFeed);

const styles = StyleSheet.create({
  listContent: { gap: SPACING.sm + 2 },
  card: { width: CARD_WIDTH },
  posterWrap: { position: 'relative' },
  poster: { width: CARD_WIDTH, height: CARD_WIDTH * 1.4, borderRadius: RADIUS.sm },
  posterPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  raterAvatar: {
    position: 'absolute', top: 6, left: 6,
    width: 26, height: 26, borderRadius: 13, borderWidth: 1.5,
    alignItems: 'center', justifyContent: 'center',
    overflow: 'hidden',
  },
  raterAvatarImg: { width: '100%', height: '100%' },
  raterAvatarText: { ...TYPOGRAPHY.captionBold, color: '#fff' },
  badgeWrap: { position: 'absolute', bottom: 6, right: 6 },
});
