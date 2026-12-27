import React, { useRef } from 'react';
import { Animated, Pressable } from 'react-native';
import { PRESS_SCALE, DURATION, EASE } from '../theme/tokens';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * Drop-in tactile replacement for TouchableOpacity.
 *
 * Audit finding (Phase 5, motion pass): PRESS_SCALE/DURATION/EASE already
 * existed in tokens.js and are well-designed, but were only actually wired
 * up in 3 files. The other ~730 TouchableOpacity instances across the app
 * only get the default opacity fade, no scale, so most of the app's
 * buttons and cards don't have the "physical, tactile" press feedback the
 * design direction calls for.
 *
 * IMPORTANT: `style` goes directly on the animated Pressable itself (not
 * on a separate inner View), this is a single AnimatedPressable, not a
 * Pressable-wrapping-an-Animated.View. An earlier version of this
 * component put layout style (flex, padding, alignItems) on an inner
 * wrapper while the outer Pressable stayed unstyled, which broke flex
 * sizing wherever the button was itself a flex child (e.g. `flex: 1` in a
 * row), the button rendered as a collapsed/empty pill. Keeping everything
 * on one component avoids that class of bug entirely.
 */
export default function PressScale({
  onPress,
  onPressIn,
  onPressOut,
  disabled,
  style,
  children,
  scaleTo = PRESS_SCALE,
  ...rest
}) {
  const scale = useRef(new Animated.Value(1)).current;

  const handlePressIn = (e) => {
    Animated.timing(scale, {
      toValue: scaleTo,
      duration: DURATION.press,
      easing: EASE.standard,
      useNativeDriver: true,
    }).start();
    onPressIn?.(e);
  };

  const handlePressOut = (e) => {
    // A short spring back feels snappier than a second linear fade.
    Animated.spring(scale, { toValue: 1, speed: 40, bounciness: 4, useNativeDriver: true }).start();
    onPressOut?.(e);
  };

  return (
    <AnimatedPressable
      onPress={onPress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      disabled={disabled}
      style={[style, { transform: [{ scale }] }, disabled && { opacity: 0.5 }]}
      {...rest}
    >
      {children}
    </AnimatedPressable>
  );
}
