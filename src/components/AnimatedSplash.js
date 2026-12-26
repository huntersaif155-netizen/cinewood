import React, { useEffect, useRef } from 'react';
import { Text, Animated, StyleSheet } from 'react-native';
import { useThemeColors } from '../theme/palette';

export default function AnimatedSplash({ onFinish }) {
  const colors = useThemeColors();
  const logoScale = useRef(new Animated.Value(0.8)).current;
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const taglineOpacity = useRef(new Animated.Value(0)).current;
  const overlayOpacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.sequence([
      Animated.parallel([
        Animated.spring(logoScale, { toValue: 1, friction: 5, tension: 40, useNativeDriver: true }),
        Animated.timing(logoOpacity, { toValue: 1, duration: 500, useNativeDriver: true }),
      ]),
      Animated.timing(taglineOpacity, { toValue: 1, duration: 400, useNativeDriver: true }),
      Animated.delay(500),
      Animated.timing(overlayOpacity, { toValue: 0, duration: 400, useNativeDriver: true }),
    ]).start(() => onFinish && onFinish());
  }, []);

  return (
    <Animated.View style={[styles.container, { backgroundColor: colors.bg, opacity: overlayOpacity }]}>
      <Animated.Text style={[styles.logo, { color: colors.text, opacity: logoOpacity, transform: [{ scale: logoScale }] }]}>
        Cine<Text style={[styles.logoAccent, { color: colors.primary }]}>wood</Text>
      </Animated.Text>
      <Animated.Text style={[styles.tagline, { color: colors.textSecondary, opacity: taglineOpacity }]}>
        Discover • Rate • Share • Discuss
      </Animated.Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  // letterSpacing on Android adds its gap AFTER every character, including
  // the last one — so a centered box measures wider than what's actually
  // visible, and the text reads as pushed left of true center. The
  // negative marginRight below cancels out exactly that one phantom
  // trailing gap so centering is based on the real visible width.
  logo: { fontFamily: 'Fredoka-SemiBold', fontSize: 40, letterSpacing: -0.5, marginRight: 0.5 },
  logoAccent: {},
  tagline: { fontFamily: 'Nunito', marginTop: 10, fontSize: 14, textAlign: 'center' },
});
