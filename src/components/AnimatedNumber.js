import React, { useEffect, useRef, useState } from 'react';
import { Text } from 'react-native';

// A number that visibly counts/rolls to a new value instead of snapping —
// used for live stuff (vote tallies, XP, counters) where the change itself
// is worth noticing, not just the end state. Keeps whatever text style is
// passed in; only the digits animate. Plain JS interval rather than
// reanimated: a counting label doesn't need frame-perfect timing, and
// animating actual native Text content through reanimated needs its own
// Animated.Text/useAnimatedProps plumbing that buys nothing extra here.
export default function AnimatedNumber({ value, style, duration = 450 }) {
  const fromRef = useRef(value);
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    const from = fromRef.current;
    fromRef.current = value;
    if (from === value) return undefined;

    const start = Date.now();
    const id = setInterval(() => {
      const t = Math.min((Date.now() - start) / duration, 1);
      const eased = 1 - (1 - t) ** 3; // ease-out cubic
      setDisplay(Math.round(from + (value - from) * eased));
      if (t >= 1) clearInterval(id);
    }, 40);
    return () => clearInterval(id);
  }, [value, duration]);

  return <Text style={style}>{display}</Text>;
}
