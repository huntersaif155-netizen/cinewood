import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Animated, Easing } from 'react-native';
// See CfinderScreen.js for why — same headerless-screen-on-Android issue.
import { SafeAreaView } from 'react-native-safe-area-context';
import LottieView from 'lottie-react-native';
import { useThemeColors } from '../theme/palette';

// Rotating status lines, same spirit as watching an AI "think" through a
// problem step by step — makes the wait feel like real, deliberate work
// happening on the user's behalf rather than a bare spinner. Ordered
// roughly to match what runCfinderSearch is actually doing (discover call
// -> exclusion filtering -> franchise check -> final trim), though the
// exact timing isn't tied 1:1 to real progress — it's paced for feel.
const THINKING_LINES = [
  'Reading the room...',
  'Cross-referencing your taste...',
  'Digging through the TMDb archives...',
  "Politely skipping anything you've already rated...",
  'Weighing a few thousand possibilities...',
  "Checking what's already on your watchlist...",
  'Narrowing it down...',
  'Almost there...',
];

// Slow enough to actually read a full line before it changes — the first
// version of this rotated every 1.6s, which several people (correctly)
// couldn't keep up with. ~3.4s gives a full 2-3 second read plus the
// fade transition either side.
const LINE_INTERVAL_MS = 3400;

const MAN_AND_ROBOT_ANIMATION = require('../assets/animations/man-and-robot-workspace.json');

// `visible=false` triggers a fade-out (see CfinderScreen's transition into
// results) instead of an instant unmount — the parent keeps this mounted
// for the ~300ms the fade takes, then swaps to results underneath.
export default function CfinderThinkingOverlay({ visible = true }) {
  const colors = useThemeColors();
  const [lineIndex, setLineIndex] = useState(0);
  const fade = useRef(new Animated.Value(1)).current;
  const overlayOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const interval = setInterval(() => {
      Animated.timing(fade, { toValue: 0, duration: 220, useNativeDriver: true }).start(() => {
        setLineIndex((i) => (i + 1) % THINKING_LINES.length);
        Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: true }).start();
      });
    }, LINE_INTERVAL_MS);
    return () => clearInterval(interval);
  }, []);

  // Whole-overlay show/hide — separate Animated.Value from `fade` above
  // (that one only ever drives the rotating line's own crossfade). Fades
  // in on mount, fades out when the parent flips `visible` to false right
  // before swapping to results, so the handoff reads as one continuous
  // motion instead of a hard cut.
  useEffect(() => {
    Animated.timing(overlayOpacity, {
      toValue: visible ? 1 : 0,
      duration: 300,
      easing: visible ? Easing.out(Easing.quad) : Easing.in(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [visible]);

  return (
    <SafeAreaView style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg, padding: 32 }}>
      <Animated.View style={{ opacity: overlayOpacity, alignItems: 'center' }}>
        <LottieView
          source={MAN_AND_ROBOT_ANIMATION}
          autoPlay
          loop
          resizeMode="contain"
          style={{ width: 260, height: 139 }}
        />

        <Text style={{ fontFamily: 'Fredoka-SemiBold', fontSize: 18, color: colors.text, marginTop: 20, textAlign: 'center' }}>
          Cinewood Cfinder is on it
        </Text>

        <Animated.Text
          style={{
            fontFamily: 'Nunito-Bold', fontSize: 13.5, color: colors.textSecondary,
            marginTop: 10, textAlign: 'center', opacity: fade,
          }}
        >
          {THINKING_LINES[lineIndex]}
        </Animated.Text>

        <View style={{ flexDirection: 'row', gap: 6, marginTop: 22 }}>
          {THINKING_LINES.map((_, i) => (
            <View
              key={i}
              style={{
                width: 6, height: 6, borderRadius: 999,
                backgroundColor: i === lineIndex ? colors.primary : colors.border,
              }}
            />
          ))}
        </View>
      </Animated.View>
    </SafeAreaView>
  );
}
