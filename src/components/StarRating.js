import React, { useRef } from 'react';
import { View, TouchableOpacity, Animated } from 'react-native';
import { Star } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';

// stars: current value 0-10. onChange: fn(newValue) or null for read-only display.
// Chunky, rounded, filled stars (not thin outlines) that squash-and-bounce on
// tap — each star up to the tapped one pops in a quick cascading wave so
// rating something feels like a little celebration instead of a form field.
export default function StarRating({ stars = 0, onChange = null, size = 28 }) {
  const colors = useThemeColors();
  const isInteractive = typeof onChange === 'function';
  const scales = useRef(Array.from({ length: 10 }, () => new Animated.Value(1))).current;

  const bounce = (n) => {
    Haptics.selectionAsync();
    const anims = scales.slice(0, n).map((scale, i) =>
      Animated.sequence([
        Animated.delay(i * 18),
        Animated.spring(scale, { toValue: 1.3, useNativeDriver: true, speed: 60, bounciness: 12 }),
        Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 9 }),
      ])
    );
    Animated.parallel(anims).start();
  };

  const press = (n) => {
    bounce(n);
    onChange(n);
  };

  return (
    <View
      style={{ flexDirection: 'row', flexWrap: 'wrap' }}
      accessible={!isInteractive}
      accessibilityLabel={!isInteractive ? `Rated ${stars} out of 10` : undefined}
    >
      {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => {
        const earned = n <= stars;
        const StarWrapper = isInteractive ? TouchableOpacity : View;
        return (
          <StarWrapper
            key={n}
            onPress={isInteractive ? () => press(n) : undefined}
            activeOpacity={0.7}
            accessibilityRole={isInteractive ? 'button' : undefined}
            accessibilityLabel={isInteractive ? `Rate ${n} out of 10 stars` : undefined}
          >
            <Animated.View style={{ marginRight: 2, marginBottom: 4, transform: [{ scale: scales[n - 1] }] }}>
              <Star
                size={size}
                color={earned ? colors.secondary : colors.border}
                fill={earned ? colors.secondary : 'transparent'}
                strokeWidth={earned ? 1.5 : 2}
                strokeLinejoin="round"
              />
            </Animated.View>
          </StarWrapper>
        );
      })}
    </View>
  );
}
