import React, { useEffect } from 'react';
import { View, StyleSheet } from 'react-native';
import Animated, { useSharedValue, useAnimatedStyle, withRepeat, withTiming, Easing } from 'react-native-reanimated';
import { useThemeColors } from '../theme/palette';

// A single pulsing placeholder block. Opacity-only animation (no layout
// properties), so it's cheap — safe to have several on screen at once —
// and can never itself cause a layout shift. Sizing/shape are entirely up
// to the caller (width/height/radius) so composed skeletons can be built
// to match the exact real component they stand in for.
export function SkeletonBlock({ width, height, radius = 8, style }) {
  const colors = useThemeColors();
  const pulse = useSharedValue(0);

  useEffect(() => {
    pulse.value = withRepeat(
      withTiming(1, { duration: 900, easing: Easing.inOut(Easing.ease) }),
      -1,
      true, // ping-pong — a steady breathing pulse, not a snap
    );
  }, []);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: 0.5 + pulse.value * 0.28,
  }));

  return (
    <Animated.View
      style={[
        { width, height, borderRadius: radius, backgroundColor: colors.border },
        animatedStyle,
        style,
      ]}
    />
  );
}

export const skeletonStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
});
