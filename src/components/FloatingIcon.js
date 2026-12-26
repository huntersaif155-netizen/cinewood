import React, { useEffect } from 'react';
import Animated, { useSharedValue, useAnimatedStyle, withRepeat, withSequence, withTiming, Easing } from 'react-native-reanimated';

// A slow, gentle up-down bob for an otherwise-static empty-state icon —
// small enough to read as "alive," not distracting on a screen someone
// might sit on for a while (a loading list, a cleared-out inbox). Wrap any
// icon in this; it has no opinion on what's inside.
export default function FloatingIcon({ children, distance = 6, duration = 1400 }) {
  const translateY = useSharedValue(0);

  useEffect(() => {
    translateY.value = withRepeat(
      withSequence(
        withTiming(-distance, { duration, easing: Easing.inOut(Easing.sin) }),
        withTiming(0, { duration, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      false
    );
  }, [distance, duration, translateY]);

  const style = useAnimatedStyle(() => ({ transform: [{ translateY: translateY.value }] }));

  return <Animated.View style={style}>{children}</Animated.View>;
}
