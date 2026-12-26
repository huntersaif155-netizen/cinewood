// Wraps any message row (text, content card, poll, game, wrapped, etc.) with
// a WhatsApp/Instagram-style "swipe right to reply" gesture. Deliberately
// generic — it knows nothing about message types, it just reveals a reply
// icon as the child is dragged right and fires onReply() past a threshold.
//
// activeOffsetX/failOffsetY below are what keep this from fighting the
// FlatList's vertical scroll: the pan gesture only "claims" the touch once
// the finger has moved a few px horizontally, and gives up immediately if
// the movement is mostly vertical.
import React, { useCallback } from 'react';
import { StyleSheet } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  runOnJS,
  interpolate,
  Extrapolation,
} from 'react-native-reanimated';
import { Reply } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';

const MAX_DRAG = 64;
const TRIGGER_AT = 46;

export default function SwipeToReply({ children, onReply, color = '#8E8E93', disabled = false }) {
  const translateX = useSharedValue(0);
  const triggered = useSharedValue(false);

  const fireReply = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onReply?.();
  }, [onReply]);

  const pan = Gesture.Pan()
    .enabled(!disabled)
    .activeOffsetX(12)
    .failOffsetY([-10, 10])
    .onChange((e) => {
      if (e.translationX <= 0) {
        translateX.value = 0;
        return;
      }
      translateX.value = Math.min(e.translationX, MAX_DRAG);
      const shouldTrigger = translateX.value >= TRIGGER_AT;
      if (shouldTrigger && !triggered.value) {
        triggered.value = true;
        runOnJS(Haptics.selectionAsync)();
      } else if (!shouldTrigger && triggered.value) {
        triggered.value = false;
      }
    })
    .onEnd(() => {
      if (triggered.value) {
        runOnJS(fireReply)();
      }
      translateX.value = withSpring(0, { damping: 18, stiffness: 220 });
      triggered.value = false;
    });

  const rowStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  const iconStyle = useAnimatedStyle(() => ({
    opacity: interpolate(translateX.value, [0, TRIGGER_AT], [0, 1], Extrapolation.CLAMP),
    transform: [
      { translateX: interpolate(translateX.value, [0, MAX_DRAG], [-10, 0], Extrapolation.CLAMP) },
      { scale: interpolate(translateX.value, [0, TRIGGER_AT], [0.6, 1], Extrapolation.CLAMP) },
    ],
  }));

  return (
    <Animated.View style={styles.wrap}>
      <Animated.View style={[styles.icon, iconStyle]}>
        <Reply size={18} color={color} />
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View style={rowStyle}>{children}</Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { justifyContent: 'center' },
  icon: { position: 'absolute', left: -28, top: 0, bottom: 0, justifyContent: 'center' },
});
