import { useEffect, useRef, useState } from 'react';
import { Animated } from 'react-native';

// Watches a number and, whenever it goes UP, pops a small "+N" badge that
// floats up and fades out. Resets its baseline whenever `resetKey` changes,
// so switching from your own profile to someone else's doesn't show a
// misleading delta from the previous person's numbers.
export function useAnimatedDelta(value, resetKey) {
  const prevRef = useRef(value);
  const resetKeyRef = useRef(resetKey);
  const [delta, setDelta] = useState(0);
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (resetKeyRef.current !== resetKey) {
      resetKeyRef.current = resetKey;
      prevRef.current = value;
      setDelta(0);
      return;
    }

    const prev = prevRef.current;
    if (typeof value === 'number' && typeof prev === 'number' && value > prev) {
      setDelta(value - prev);
      opacity.setValue(1);
      translateY.setValue(0);
      Animated.sequence([
        Animated.delay(600),
        Animated.parallel([
          Animated.timing(opacity, { toValue: 0, duration: 900, useNativeDriver: true }),
          Animated.timing(translateY, { toValue: -18, duration: 1100, useNativeDriver: true }),
        ]),
      ]).start(() => setDelta(0));
    }
    prevRef.current = value;
  }, [value, resetKey]);

  return { delta, opacity, translateY };
}