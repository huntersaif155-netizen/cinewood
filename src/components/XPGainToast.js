import React, { useEffect } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Animated, {
  useSharedValue, useAnimatedStyle, withSequence, withTiming, withDelay, Easing, runOnJS,
} from 'react-native-reanimated';
import { Sparkles } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeColors } from '../theme/palette';

const FADE_IN_MS = 160;
const HOLD_MS = 650;
const FADE_OUT_MS = 320;

// gain: { amount, key } | null. `amount` is meant to be set synchronously,
// client-side, the instant a rating is submitted (see ContentDetailScreen's
// submitRating — it computes this with the exact same
// computeRatingActivityXP formula the actual Firestore write uses, so the
// number shown here always matches what lands in the DB) rather than
// waiting on that write's own round trip. `key` just needs to be unique
// per rating (Date.now() is fine) — two ratings back to back can easily
// award the identical XP amount, and if this effect keyed off `amount`
// alone, React would see no change and the second toast simply wouldn't
// replay.
//
// Deliberately its own small floating pill, positioned low on screen —
// not stacked with SimpleToast/BadgeToast up near the status bar, since
// a rating that also happens to unlock a badge would otherwise show two
// toasts competing for the same spot at once.
export default function XPGainToast({ gain, onDone }) {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const opacity = useSharedValue(0);
  const translateY = useSharedValue(0);
  const scale = useSharedValue(0.7);
  const runId = useSharedValue(0);
  const amount = gain?.amount;

  useEffect(() => {
    if (gain == null) return;
    opacity.value = 0;
    translateY.value = 0;
    scale.value = 0.7;
    // A second rating landing while the first toast is still fading out
    // restarts this whole effect — without this guard, the FIRST
    // animation's own already-scheduled completion callback would still
    // fire afterward and clear the second toast's state early (calling
    // onDone for a toast that isn't the one currently on screen).
    runId.value += 1;
    const myRunId = runId.value;

    const totalMs = FADE_IN_MS + HOLD_MS + FADE_OUT_MS;
    opacity.value = withSequence(
      withTiming(1, { duration: FADE_IN_MS, easing: Easing.out(Easing.quad) }),
      withDelay(
        HOLD_MS,
        withTiming(0, { duration: FADE_OUT_MS, easing: Easing.in(Easing.quad) }, (finished) => {
          if (finished && onDone && runId.value === myRunId) runOnJS(onDone)();
        }),
      ),
    );
    // One continuous upward drift for the whole lifecycle (rather than
    // rising then falling back) — reads as "floating up and away", not
    // "bouncing".
    translateY.value = withTiming(-26, { duration: totalMs, easing: Easing.out(Easing.cubic) });
    scale.value = withSequence(
      withTiming(1.08, { duration: FADE_IN_MS, easing: Easing.out(Easing.back(1.8)) }),
      withTiming(1, { duration: 120 }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gain?.key]);

  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }, { scale: scale.value }],
  }));

  if (gain == null) return null;

  return (
    <View pointerEvents="none" style={[styles.wrap, { bottom: insets.bottom + 96 }]}>
      <Animated.View style={style}>
        <View style={[styles.pill, { backgroundColor: colors.primary }]}>
          <Sparkles size={15} color="#fff" fill="#fff" />
          <Text style={styles.text}>+{amount} XP</Text>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 80 },
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 9, paddingHorizontal: 18,
    borderRadius: 999, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 8,
  },
  text: { color: '#fff', fontFamily: 'Nunito-Bold', fontSize: 15 },
});
