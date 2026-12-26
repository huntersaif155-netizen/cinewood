import React, { useEffect } from 'react';
import { View, StyleSheet } from 'react-native';
import Animated, { useSharedValue, useAnimatedStyle, withRepeat, withSequence, withTiming, withDelay, Easing } from 'react-native-reanimated';
import { useThemeColors } from '../theme/palette';
import { RADIUS } from '../theme/tokens';

// Three dots, each animating the same up-then-down bounce, staggered by
// 120ms so they ripple left to right instead of pulsing in unison — the
// staggering is what actually reads as "typing" rather than just "a
// blinking bubble." Runs continuously (withRepeat, -1) for as long as
// this component is mounted; ChatScreen only mounts it while
// typingLabel is truthy, so there's nothing to start/stop by hand.
function Dot({ delay, colors }) {
  const translateY = useSharedValue(0);
  useEffect(() => {
    translateY.value = withDelay(
      delay,
      withRepeat(
        withSequence(
          withTiming(-4, { duration: 260, easing: Easing.out(Easing.quad) }),
          withTiming(0, { duration: 260, easing: Easing.in(Easing.quad) }),
          withTiming(0, { duration: 300 }) // brief rest before the next ripple pass
        ),
        -1,
        false
      )
    );
  }, [delay]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: translateY.value }] }));
  return <Animated.View style={[styles.dot, { backgroundColor: colors.textSecondary }, style]} />;
}

export default function TypingDots() {
  const colors = useThemeColors();
  return (
    <View style={[styles.bubble, { backgroundColor: colors.surface }]}>
      <Dot delay={0} colors={colors} />
      <Dot delay={120} colors={colors} />
      <Dot delay={240} colors={colors} />
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: RADIUS.lg,
    borderBottomLeftRadius: 4,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
});
