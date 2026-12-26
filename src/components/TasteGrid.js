import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Film } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { SPACING, RADIUS, TYPOGRAPHY } from '../theme/tokens';

const MAX_ITEMS = 6;

// "Psychological thrillers, slow-burn heists & one-shot dramas" — the tags
// ARE the headline here, not a caption underneath a generic "Picked for
// your taste" label.
export function tasteHeadline(tags) {
  const list = (tags || []).slice(0, 3);
  if (list.length === 0) return 'Your taste, right now';
  if (list.length === 1) return list[0];
  if (list.length === 2) return `${list[0]} & ${list[1]}`;
  return `${list[0]}, ${list[1]} & ${list[2]}`;
}

/**
 * A 2-column, landscape-cropped grid — deliberately not another poster
 * carousel, so the rhythm changes right after "Because you rated"'s
 * carousel above it. Crops posters to a wider frame when that's all a
 * title has; prefers backdropUrl when present.
 */
function TasteGrid({ items, onSelect }) {
  const colors = useThemeColors();
  if (!items || items.length === 0) return null;
  const shown = items.slice(0, MAX_ITEMS);

  return (
    <View style={styles.grid}>
      {shown.map((item) => {
        const image = item.backdropUrl || item.thumbnailUrl || item.posterUrl;
        return (
          <TouchableOpacity
            key={item.id || item.tmdbId}
            activeOpacity={0.85}
            onPress={() => { Haptics.selectionAsync(); onSelect(item); }}
            style={styles.card}
          >
            <View style={[styles.imageWrap, { backgroundColor: colors.surface }]}>
              {image ? (
                <Image
                  source={{ uri: image }}
                  style={StyleSheet.absoluteFill}
                  contentFit="cover"
                  transition={150}
                  cachePolicy="memory-disk"
                />
              ) : (
                <View style={[StyleSheet.absoluteFill, styles.placeholder]}>
                  <Film size={22} color={colors.textSecondary} />
                </View>
              )}
              <LinearGradient
                colors={['transparent', 'rgba(0,0,0,0.75)']}
                style={StyleSheet.absoluteFill}
              />
              <Text style={styles.cardTitle} numberOfLines={1}>{item.name}</Text>
            </View>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export default React.memo(TasteGrid);

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  card: { width: '48.5%', marginBottom: SPACING.sm + 4 },
  imageWrap: {
    height: 100,
    borderRadius: RADIUS.md,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  placeholder: { alignItems: 'center', justifyContent: 'center' },
  cardTitle: {
    color: '#FFFFFF',
    ...TYPOGRAPHY.captionBold,
    padding: SPACING.sm,
  },
});
