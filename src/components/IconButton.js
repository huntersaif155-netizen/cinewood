import React, { useRef } from 'react';
import { TouchableOpacity, View, Text, Animated, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';

/**
 * A polished icon button — soft glass capsule, subtle gradient ring, and a
 * satisfying press animation. Used anywhere a bare icon glyph used to sit
 * alone (header actions, toggles, sends…) so the whole app reads as one
 * considered icon system instead of default glyphs.
 *
 * icon: a lucide-react-native icon component (e.g. `Bell`), not a name string.
 *
 * variant:
 *  - 'glass'  (default) — frosted circular button, for header/nav actions
 *  - 'solid'  — filled gradient circle, for primary actions like "send"
 *  - 'ghost'  — no background, just the animated glyph (for inline reactions)
 */
export default function IconButton({
  icon: Icon,
  size = 20,
  iconColor,
  active = false,
  activeColor,
  variant = 'glass',
  badge,
  buttonSize = 40,
  onPress,
  style,
  haptic = 'selection',
  accessibilityLabel,
}) {
  const colors = useThemeColors();
  const resolvedActiveColor = activeColor || colors.primary;
  const scale = useRef(new Animated.Value(1)).current;

  const press = () => {
    if (haptic === 'selection') Haptics.selectionAsync();
    else if (haptic === 'light') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Animated.sequence([
      Animated.spring(scale, { toValue: 0.86, useNativeDriver: true, speed: 60, bounciness: 4 }),
      Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 30, bounciness: 9 }),
    ]).start();
    onPress?.();
  };

  const glyphColor = iconColor || (active ? (variant === 'solid' ? '#fff' : resolvedActiveColor) : colors.text);

  const content = (
    <Icon size={size} color={glyphColor} />
  );

  return (
    <TouchableOpacity
      activeOpacity={0.75}
      onPress={press}
      style={style}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      <Animated.View style={{ transform: [{ scale }] }}>
        {variant === 'solid' ? (
          <LinearGradient
            colors={active ? [resolvedActiveColor, resolvedActiveColor] : [colors.primary, colors.secondary]}
            style={[styles.base, { width: buttonSize, height: buttonSize, borderRadius: buttonSize / 2 }]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
          >
            {content}
          </LinearGradient>
        ) : variant === 'ghost' ? (
          <View style={[styles.ghost, { width: buttonSize, height: buttonSize, borderRadius: buttonSize / 2 }]}>
            {content}
          </View>
        ) : (
          <View
            style={[
              styles.base,
              {
                backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
                shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 3,
                width: buttonSize, height: buttonSize, borderRadius: buttonSize / 2,
              },
              active && { borderColor: resolvedActiveColor, backgroundColor: `${resolvedActiveColor}29` },
            ]}
          >
            {content}
          </View>
        )}

        {badge != null && badge !== 0 && (
          <View style={[styles.badge, { backgroundColor: colors.lost, borderColor: colors.bg }]}>
            <Text style={styles.badgeText}>{badge > 99 ? '99+' : badge}</Text>
          </View>
        )}
      </Animated.View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  base: { alignItems: 'center', justifyContent: 'center' },
  ghost: { alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute', top: -4, right: -4, minWidth: 18, height: 18, borderRadius: 9,
    paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5,
  },
  badgeText: { color: '#fff', ...TYPOGRAPHY.tiny },
});
