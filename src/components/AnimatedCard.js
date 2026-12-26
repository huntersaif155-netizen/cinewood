import React from 'react';
import { Pressable } from 'react-native';
import Animated, { useSharedValue, useAnimatedStyle, withSpring, FadeInDown, Easing } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';

// House style for every tappable card in Duels/Judge (and anywhere else
// that wants it): a gentle press-in scale — same spring values already
// used for the chat composer's send button, so it reads as one app, not a
// patchwork — plus an optional staggered fade/slide-in for first mount in
// a list. Wrapping an existing card in this instead of TouchableOpacity is
// a drop-in swap: same onPress, same style prop.
export default function AnimatedCard({
  onPress, onLongPress, disabled, style, children,
  index = 0, staggerEntrance = true, haptic = 'selection',
  accessibilityLabel, accessibilityRole = 'button',
}) {
  const scale = useSharedValue(1);
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  const handlePressIn = () => {
    scale.value = withSpring(0.96, { damping: 16, stiffness: 300 });
  };
  const handlePressOut = () => {
    scale.value = withSpring(1, { damping: 14, stiffness: 260 });
  };
  const handlePress = () => {
    if (haptic === 'selection') Haptics.selectionAsync();
    else if (haptic === 'impact') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    onPress?.();
  };

  // Capped delay so a long list doesn't make the last rows wait ages —
  // and this only ever plays once per mounted instance, so FlatList
  // recycling doesn't replay it on every scroll.
  const entering = staggerEntrance
    ? FadeInDown.delay(Math.min(index * 45, 360)).duration(260).easing(Easing.out(Easing.cubic))
    : undefined;

  return (
    <Animated.View entering={entering}>
      <Animated.View style={pressStyle}>
        <Pressable
          onPress={handlePress}
          onLongPress={onLongPress}
          onPressIn={handlePressIn}
          onPressOut={handlePressOut}
          disabled={disabled}
          style={style}
          accessibilityRole={accessibilityRole}
          accessibilityLabel={accessibilityLabel}
        >
          {children}
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
}
