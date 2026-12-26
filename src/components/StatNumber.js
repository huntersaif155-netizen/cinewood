import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Animated, TouchableOpacity, StyleSheet, Easing } from 'react-native';
import { useThemeColors } from '../theme/palette';

const ROW_HEIGHT = 26;
// Every label reserves this much height regardless of how many lines its
// own text actually takes — "hours watched" wraps to 2 lines while
// "friends" fits on 1, and without a shared reservation the shorter
// columns get extra centering slack in the row and their numbers drift
// down relative to the ones with a taller (2-line) label. This is what
// keeps every number sitting on the exact same baseline no matter what
// the label says.
const LABEL_HEIGHT = 30;

// One number in a profile's hero stats row. Whenever `value` changes from
// what's currently on screen, the old number rolls up and out while the new
// one rolls up into place — a slot-machine reel, not a floating "+N" badge.
// It does NOT compare to any "previous session" value on its own; it only
// reacts to its own value prop changing while mounted. That's deliberate —
// the caller (ProfileScreen) is the one responsible for deciding whether
// today's number differs from last time (via the local cache), and simply
// renders that resolved number here. This component only ever animates a
// REAL on-screen change, so there's no risk of it inventing an animation
// for a cache hit.
//
// `formatValue` is optional — pass it when the raw number needs different
// on-screen formatting (e.g. "1.25k" for hours watched past 1000). The
// comparison that decides whether to animate always uses the raw `value`,
// so formatting never affects whether a roll happens.
export default function StatNumber({ value, label, hint, onPress, style, formatValue, labelSize = 11.5 }) {
  const colors = useThemeColors();
  const format = formatValue || ((v) => String(v));
  const [displayed, setDisplayed] = useState(value);
  const [incoming, setIncoming] = useState(null);
  const translateY = useRef(new Animated.Value(0)).current;
  const isFirstRender = useRef(true);
  // Latest value we're trying to land on. When an animation is already in
  // flight and a newer value arrives, we only update this + `incoming` — we
  // never touch translateY mid-flight. Resetting translateY while a roll is
  // already animating is what caused the visible snap/blink: the reel would
  // jump back to fully showing the OLD number for a frame before restarting.
  // Instead, the in-flight animation is left alone and simply reveals
  // whatever the freshest `incoming` is by the time it completes.
  const targetRef = useRef(value);
  const animatingRef = useRef(false);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      setDisplayed(value);
      targetRef.current = value;
      return;
    }
    if (value === targetRef.current) return; // already headed there (or already showing it)
    targetRef.current = value;

    if (animatingRef.current) {
      // A roll is already in progress — just retarget what it reveals when
      // it lands. The animation itself keeps running smoothly, untouched.
      setIncoming(value);
      return;
    }

    animatingRef.current = true;
    setIncoming(value);
    Animated.timing(translateY, {
      toValue: -ROW_HEIGHT,
      duration: 1100,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start(() => {
      animatingRef.current = false;
      // Land on whatever the latest known target is — if more updates came
      // in while this was animating, targetRef.current already reflects the
      // freshest one, so we never show a stale intermediate value.
      setDisplayed(targetRef.current);
      setIncoming(null);
      translateY.setValue(0);
      // A change may have arrived in the instant between the animation
      // finishing and this callback running — if displayed already matches
      // the target there's nothing to do; otherwise the next value-change
      // effect run will pick it up normally.
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const Wrapper = onPress ? TouchableOpacity : View;

  return (
    <Wrapper style={[styles.stat, style]} activeOpacity={onPress ? 0.7 : 1} onPress={onPress}>
      <View style={styles.reelWindow}>
        <Animated.View style={{ transform: [{ translateY }] }}>
          <Text style={[styles.num, { color: colors.primary }]}>{format(displayed)}</Text>
          {incoming !== null && <Text style={[styles.num, { color: colors.primary }]}>{format(incoming)}</Text>}
        </Animated.View>
      </View>
      <Text
        numberOfLines={2}
        style={{ fontSize: labelSize, color: colors.textSecondary, fontFamily: 'Nunito-Bold', letterSpacing: 0.1, textAlign: 'center', height: LABEL_HEIGHT, lineHeight: 15 }}
      >
        {label}
      </Text>
      {hint && <Text style={[styles.hint, { color: colors.textSecondary }]}>{hint}</Text>}
    </Wrapper>
  );
}

const styles = StyleSheet.create({
  stat: { flex: 1, alignItems: 'center', gap: 4 },
  reelWindow: { height: ROW_HEIGHT, overflow: 'hidden', width: '100%' },
  num: {
    fontFamily: 'Nunito-Bold', fontSize: 20,
    letterSpacing: -0.3, lineHeight: ROW_HEIGHT, textAlign: 'center',
  },
  hint: { fontFamily: 'Nunito', fontSize: 10, marginTop: 2, textAlign: 'center', maxWidth: 120 },
});
