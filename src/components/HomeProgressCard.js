import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import Animated, {
  useSharedValue, useAnimatedStyle, useAnimatedReaction, withTiming, Easing, runOnJS,
} from 'react-native-reanimated';
import { Trophy } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { SPACING, RADIUS, TYPOGRAPHY, shadow } from '../theme/tokens';

const COUNT_UP_MS = 700;
// A real cubic-bezier rather than a built-in curve, matching this app's
// other hand-tuned easings (see theme/tokens.js EASE) — strong ease-out,
// same shape either direction (gaining XP or losing it on a deleted
// rating both read as one smooth settle, not a jarring snap-back).
const XP_EASE = Easing.bezier(0.23, 1, 0.32, 1);

// levelInfo: { level, title, xp, xpIntoLevel, xpForLevel } — the exact
// shape computeLevelInfo (services/badges.js via getBadgeShelfData /
// getQuickLevelInfo) already returns, so this card and the Badges
// screen's own header can never show two different numbers for the same
// thing.
//
// Fully UI-thread-driven (react-native-reanimated), not the classic
// Animated.Value + JS listener this used to be — that meant every single
// animation frame crossed the JS bridge to update React state (both the
// bar's width AND the XP number), which is exactly the kind of thing
// that reads as janky/stuttery on a device that's already dropping
// frames rather than "smooth". The bar's fill now lives entirely on the
// UI thread; the XP number only crosses back to JS when its rounded
// integer value actually changes (so still smooth to the eye at normal
// count speeds, without bridging on every frame).
export default function HomeProgressCard({ levelInfo, unlockedCount, totalCount, onPress }) {
  const colors = useThemeColors();
  const initial = deriveDisplay(levelInfo);
  const pct = useSharedValue(initial?.pct ?? 0);
  const xpIntoLevelShared = useSharedValue(initial?.xpIntoLevel ?? 0);
  const [xpIntoLevelText, setXpIntoLevelText] = useState(initial?.xpIntoLevel ?? 0);
  const [pctText, setPctText] = useState(Math.round(initial?.pct ?? 0));
  const [levelMeta, setLevelMeta] = useState(initial ? { level: initial.level, title: initial.title, xpForLevel: initial.xpForLevel } : null);
  const prevRef = useRef(initial);

  useEffect(() => {
    if (!levelInfo) return;
    const to = deriveDisplay(levelInfo);
    const from = prevRef.current;
    prevRef.current = to;
    setLevelMeta({ level: to.level, title: to.title, xpForLevel: to.xpForLevel });

    // Nothing to tween from yet (first paint), or the level itself
    // changed — xpIntoLevel is only comparable within the same level's
    // scale, so a level-up (or, symmetrically, a rating deletion that
    // drops a level) snaps straight to the new level's numbers instead
    // of animating a meaningless cross-level jump.
    if (!from || from.level !== to.level) {
      pct.value = to.pct;
      xpIntoLevelShared.value = to.xpIntoLevel;
      setPctText(Math.round(to.pct));
      setXpIntoLevelText(to.xpIntoLevel);
      return;
    }
    if (from.xpIntoLevel === to.xpIntoLevel) return;

    // Same easing/duration for a gain and for a loss (deleting a rating)
    // — withTiming doesn't care which direction the number moves,
    // exactly what makes "smooth both ways" fall out for free rather
    // than needing separate handling.
    pct.value = withTiming(to.pct, { duration: COUNT_UP_MS, easing: XP_EASE });
    xpIntoLevelShared.value = withTiming(to.xpIntoLevel, { duration: COUNT_UP_MS, easing: XP_EASE });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [levelInfo?.level, levelInfo?.xpIntoLevel, levelInfo?.xpForLevel, levelInfo?.title]);

  const barStyle = useAnimatedStyle(() => ({ width: `${pct.value}%` }));

  useAnimatedReaction(
    () => Math.round(pct.value),
    (current, previous) => { if (current !== previous) runOnJS(setPctText)(current); },
  );
  useAnimatedReaction(
    () => Math.round(xpIntoLevelShared.value),
    (current, previous) => { if (current !== previous) runOnJS(setXpIntoLevelText)(current); },
  );

  if (!levelInfo || !levelMeta) return null;

  return (
    <TouchableOpacity
      activeOpacity={0.9}
      onPress={() => { Haptics.selectionAsync(); onPress?.(); }}
      style={[
        { backgroundColor: colors.surface, borderRadius: RADIUS.card, padding: SPACING.base },
        shadow(colors, 'card'),
      ]}
    >
      <View className="flex-row items-center justify-between" style={{ marginBottom: 10 }}>
        <View className="flex-row items-center" style={{ gap: 8, flex: 1, minWidth: 0 }}>
          <Trophy size={18} color={colors.primary} />
          <Text style={{ ...TYPOGRAPHY.title, color: colors.text, flexShrink: 1 }} numberOfLines={1}>Level {levelMeta.level} — {levelMeta.title}</Text>
        </View>
        {typeof unlockedCount === 'number' && (
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, flexShrink: 0, marginLeft: 8 }} numberOfLines={1}>{unlockedCount}/{totalCount} badges</Text>
        )}
      </View>

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
        <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>{xpIntoLevelText} / {levelMeta.xpForLevel} XP</Text>
        <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.primary }}>{pctText}%</Text>
      </View>
      <View style={{ height: 8, borderRadius: 999, backgroundColor: colors.bg, overflow: 'hidden' }}>
        <Animated.View style={[{ height: '100%', backgroundColor: colors.primary, borderRadius: 999 }, barStyle]} />
      </View>
    </TouchableOpacity>
  );
}

function deriveDisplay(levelInfo) {
  if (!levelInfo) return null;
  return {
    level: levelInfo.level,
    title: levelInfo.title,
    xpIntoLevel: levelInfo.xpIntoLevel,
    xpForLevel: levelInfo.xpForLevel,
    pct: levelInfo.xpForLevel > 0 ? Math.min(100, (levelInfo.xpIntoLevel / levelInfo.xpForLevel) * 100) : 100,
  };
}
