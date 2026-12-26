import React, { useEffect, useRef } from 'react';
import { View, Animated, Easing, StyleSheet, Dimensions } from 'react-native';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const PIECE_COUNT = 22;
const COLORS = ['#FF6B4A', '#FFC145', '#3ED99E', '#5FB4FF', '#FF8FA3'];

function randomBetween(min, max) {
  return Math.random() * (max - min) + min;
}

function ConfettiPiece({ delay, originX }) {
  const progress = useRef(new Animated.Value(0)).current;
  const color = useRef(COLORS[Math.floor(Math.random() * COLORS.length)]).current;
  const drift = useRef(randomBetween(-70, 70)).current;
  const fallDistance = useRef(randomBetween(140, 220)).current;
  const rotations = useRef(randomBetween(1, 3) * (Math.random() < 0.5 ? -1 : 1)).current;
  const size = useRef(randomBetween(6, 10)).current;
  const isCircle = useRef(Math.random() < 0.4).current;

  useEffect(() => {
    Animated.timing(progress, {
      toValue: 1,
      duration: randomBetween(900, 1400),
      delay,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [progress, delay]);

  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [0, fallDistance] });
  const translateX = progress.interpolate({ inputRange: [0, 1], outputRange: [0, drift] });
  const rotate = progress.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${rotations * 360}deg`] });
  const opacity = progress.interpolate({ inputRange: [0, 0.8, 1], outputRange: [1, 1, 0] });

  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: originX,
        top: 0,
        width: size,
        height: size,
        backgroundColor: color,
        borderRadius: isCircle ? size / 2 : 2,
        opacity,
        transform: [{ translateX }, { translateY }, { rotate }],
      }}
    />
  );
}

// Fire-and-forget confetti burst, meant to sit inside an absolutely
// positioned overlay. Mount it (e.g. behind a conditional `celebrating`
// flag) and it plays once; unmount it to clear. No loop, no ref API needed —
// simplest way to drop a celebratory moment behind Buttercup on a top
// rating, import success, etc.
export default function Confetti({ originX = SCREEN_WIDTH / 2 }) {
  const pieces = useRef(
    Array.from({ length: PIECE_COUNT }, (_, i) => ({
      id: i,
      delay: randomBetween(0, 150),
      originX: originX + randomBetween(-60, 60),
    }))
  ).current;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {pieces.map((p) => (
        <ConfettiPiece key={p.id} delay={p.delay} originX={p.originX} />
      ))}
    </View>
  );
}
