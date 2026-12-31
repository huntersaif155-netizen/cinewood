import React, { useState } from 'react';
import { Modal, Pressable, Image, View, StyleSheet, Dimensions } from 'react-native';
import { captureScreen } from 'react-native-view-shot';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useSharedValue, useAnimatedStyle, withTiming, Easing } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';

const SIZE = Math.round(Dimensions.get('window').width * 0.72);
const MAX_SCALE = 3;
const SNAP = { duration: 140, easing: Easing.out(Easing.cubic) };

// Hold the avatar to pop it up over a blurred snapshot of the screen. Pinch
// and drag it; it snaps home when released. Tap outside to close.
export default function ZoomableAvatar({ uri, children }) {
  const [open, setOpen] = useState(false);
  const [backdrop, setBackdrop] = useState(null);
  const enter = useSharedValue(0);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const scale = useSharedValue(1);

  if (!uri) return children;
  // Google photos default to a tiny 96px copy, so ask for a sharper one.
  const largeUri = uri.replace(/=s96-c$/, '=s720-c');

  const show = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    // Android can't blur through a Modal, so blur a screenshot instead.
    const shot = await captureScreen({ format: 'jpg', quality: 0.5 }).catch(() => null);
    setBackdrop(shot);
    x.value = 0;
    y.value = 0;
    scale.value = 1;
    enter.value = 0;
    setOpen(true);
    enter.value = withTiming(1, { duration: 200, easing: Easing.bezier(0.23, 1, 0.32, 1) });
  };

  const close = () => setOpen(false);

  const pan = Gesture.Pan()
    .maxPointers(2)
    .onChange((e) => {
      x.value += e.changeX;
      y.value += e.changeY;
    })
    .onFinalize(() => {
      x.value = withTiming(0, SNAP);
      y.value = withTiming(0, SNAP);
    });

  const pinch = Gesture.Pinch()
    .onUpdate((e) => {
      scale.value = Math.min(MAX_SCALE, Math.max(0.85, e.scale));
    })
    .onFinalize(() => {
      scale.value = withTiming(1, SNAP);
    });

  return (
    <>
      <Pressable onLongPress={show} delayLongPress={280} accessibilityLabel="Profile photo, hold to enlarge">
        {children}
      </Pressable>
      <Modal visible={open} transparent statusBarTranslucent animationType="fade" onRequestClose={close}>
        <GestureHandlerRootView style={styles.root}>
          <Pressable style={StyleSheet.absoluteFill} onPress={close}>
            {backdrop && <Image source={{ uri: backdrop }} style={StyleSheet.absoluteFill} blurRadius={8} />}
            <View style={[StyleSheet.absoluteFill, styles.dim]} />
          </Pressable>
          <ZoomPhoto uri={largeUri} gesture={Gesture.Simultaneous(pan, pinch)} enter={enter} x={x} y={y} scale={scale} />
        </GestureHandlerRootView>
      </Modal>
    </>
  );
}

function ZoomPhoto({ uri, gesture, enter, x, y, scale }) {
  const style = useAnimatedStyle(() => ({
    opacity: enter.value,
    transform: [
      { translateX: x.value },
      { translateY: y.value },
      { scale: scale.value * (0.9 + 0.1 * enter.value) },
    ],
  }));
  return (
    <GestureDetector gesture={gesture}>
      <Animated.Image source={{ uri }} style={[styles.photo, style]} />
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  dim: { backgroundColor: 'rgba(0,0,0,0.45)' },
  photo: { width: SIZE, height: SIZE, borderRadius: SIZE / 2 },
});
