import React, { useRef } from 'react';
import { TouchableOpacity, Text, Animated, StyleSheet } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';

/**
 * Pill-shaped reaction control used for like / dislike / comment-count
 * actions. Replaces bare thumbs-up glyphs with a small tappable capsule
 * that fills with color + glow when active, so reactions feel like a
 * real interaction instead of a static icon next to a number.
 */
export default function ReactionPill({
  icon: Icon,
  active,
  count,
  color,
  onPress,
  size = 15,
}) {
  const colors = useThemeColors();
  const resolvedColor = color || colors.primary;
  const scale = useRef(new Animated.Value(1)).current;

  const press = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Animated.sequence([
      Animated.spring(scale, { toValue: 1.35, useNativeDriver: true, speed: 70, bounciness: 10 }),
      Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 24, bounciness: 8 }),
    ]).start();
    onPress?.();
  };

  return (
    <TouchableOpacity
      onPress={press}
      activeOpacity={0.8}
      style={[
        styles.pill,
        { backgroundColor: colors.surface, borderColor: colors.surface },
        active && { backgroundColor: `${resolvedColor}26`, borderColor: `${resolvedColor}88` },
      ]}
    >
      <Animated.View style={{ transform: [{ scale }] }}>
        <Icon
          size={size}
          color={active ? resolvedColor : colors.textSecondary}
          fill={active ? resolvedColor : 'transparent'}
        />
      </Animated.View>
      {count > 0 && (
        <Text style={[styles.count, { color: colors.textSecondary }, active && { color: resolvedColor }]}>{count}</Text>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  count: { ...TYPOGRAPHY.captionBold },
});
