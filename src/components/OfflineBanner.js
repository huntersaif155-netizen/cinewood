import React, { useEffect, useRef } from 'react';
import { Animated, Text, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WifiOff } from 'lucide-react-native';
import useOnlineStatus from '../hooks/useOnlineStatus';
import { TYPOGRAPHY } from '../theme/tokens';

// Sits above RootNavigator (mounted once in App.js) and slides down
// whenever the device loses connectivity — the app had no offline
// indicator at all before, so a dropped connection during a rating write
// or search just looked like nothing happened.
export default function OfflineBanner() {
  const isOnline = useOnlineStatus();
  const insets = useSafeAreaInsets();
  const translateY = useRef(new Animated.Value(-60)).current;

  useEffect(() => {
    Animated.spring(translateY, {
      toValue: isOnline ? -60 : 0,
      useNativeDriver: true,
      speed: 14,
      bounciness: 4,
    }).start();
  }, [isOnline, translateY]);

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.container,
        { paddingTop: insets.top + 6, transform: [{ translateY }] },
      ]}
    >
      <WifiOff size={14} color="#fff" />
      <Text style={styles.text}>You're offline — a rating will sync once you're back</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 999,
    backgroundColor: '#c0392b',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingBottom: 8,
  },
  text: {
    color: '#fff',
    ...TYPOGRAPHY.caption,
  },
});
