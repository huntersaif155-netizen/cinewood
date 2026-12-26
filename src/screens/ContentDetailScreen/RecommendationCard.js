import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Image } from 'expo-image';
import { Film, Hourglass, Star } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../../theme/palette';
import styles from './styles';
import { radius } from './constants';
import { MorphSource } from '../../components/CardMorph';

// ─── Recommended title card (horizontal strip) ───────────────────────────────
// Memoized for the same reason as CastCard — onPress is now the stable
// handleSelectRecommendation passed straight through, bound to `item` here
// rather than by the parent on every render.
const RecommendationCard = React.memo(function RecommendationCard({ item, onPress, loading, onLongPress }) {
  const colors = useThemeColors();
  return (
    <MorphSource
      style={styles.recCard}
      box={{ x: 0, y: 0, w: 110, h: 150 }}
      radius={radius.md}
      poster={item.posterUrl}
      decor={null}
    >
    {(open) => (
    <TouchableOpacity
      style={styles.recCard}
      onPress={() => { Haptics.selectionAsync(); onPress(item, open); }}
      onLongPress={onLongPress ? () => { Haptics.selectionAsync(); onLongPress(item); } : undefined}
      delayLongPress={280}
      activeOpacity={0.8}
      disabled={loading}
    >
      {item.posterUrl ? (
        <Image
          source={{ uri: item.posterUrl }}
          style={[styles.recPoster, { backgroundColor: colors.surface }]}
          contentFit="cover"
          transition={120}
          cachePolicy="disk"
          priority="low"
        />
      ) : (
        <View style={[styles.recPoster, styles.recPosterPlaceholder, { backgroundColor: colors.surface }]}>
          <Film size={22} color={colors.textSecondary} />
        </View>
      )}
      {loading && (
        <View style={styles.recLoadingOverlay}>
          <Hourglass size={18} color="#fff" />
        </View>
      )}
      <Text style={[styles.recName, { color: colors.text }]} numberOfLines={2}>{item.name}</Text>
      {item.tmdbRating != null && (
        <View style={styles.recRatingRow}>
          <Star size={10} color={colors.secondary} fill={colors.secondary} />
          <Text style={[styles.recRatingText, { color: colors.secondary }]}>{item.tmdbRating}</Text>
        </View>
      )}
    </TouchableOpacity>
    )}
    </MorphSource>
  );
});

export default RecommendationCard;
