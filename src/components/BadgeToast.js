import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Animated } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, SPACING, RADIUS } from '../theme/tokens';
import BadgeMedallion from './BadgeMedallion';
import { playConfirmSound } from '../services/sounds';

const AUTO_DISMISS_MS = 1400;

const RARITY_RIM = {
  common: '#5CC8FF',
  rare: '#B08D57',
  epic: '#C77CFF',
  legendary: '#FFD37A',
};

// Drop-in replacement for BadgeUnlockModal/BadgeUpgradeModal: same
// `badges`/`onClose` props (badges: array, cycles/auto-advances one at a
// time; onClose: called once the last one has shown). No blocking Modal,
// no BlurView backdrop, no "tap to continue" — it slides in over whatever
// screen is already there, sits for a few seconds, and clears itself.
// `variant` only changes the headline/copy, everything else is shared.
export default function BadgeToast({ badges, onClose, variant = 'unlock' }) {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(0);
  const translateY = useRef(new Animated.Value(-24)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const medallionScale = useRef(new Animated.Value(0.4)).current;
  const dismissTimer = useRef(null);

  const visible = !!badges && badges.length > 0;
  const badge = visible ? badges[index] : null;

  useEffect(() => {
    if (index >= (badges?.length || 0)) setIndex(0);
  }, [badges]);

  const advance = () => {
    if (dismissTimer.current) clearTimeout(dismissTimer.current);
    Animated.timing(opacity, { toValue: 0, duration: 160, useNativeDriver: true }).start(() => {
      if (index >= badges.length - 1) {
        setIndex(0);
        onClose();
      } else {
        setIndex((i) => i + 1);
      }
    });
  };

  useEffect(() => {
    if (!visible) return;
    translateY.setValue(-24);
    opacity.setValue(0);
    medallionScale.setValue(0.4);
    Animated.parallel([
      Animated.spring(translateY, { toValue: 0, useNativeDriver: true, friction: 8, tension: 130 }),
      Animated.timing(opacity, { toValue: 1, duration: 150, useNativeDriver: true }),
      Animated.spring(medallionScale, { toValue: 1, useNativeDriver: true, friction: 5, tension: 150, delay: 40 }),
    ]).start();
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    playConfirmSound?.();

    dismissTimer.current = setTimeout(advance, AUTO_DISMISS_MS);
    return () => { if (dismissTimer.current) clearTimeout(dismissTimer.current); };
  }, [visible, index]);

  if (!visible || !badge) return null;

  const rim = RARITY_RIM[badge.rarity] || RARITY_RIM.common;
  const headline = variant === 'upgrade' ? 'Badge Upgraded' : 'Badge Unlocked';
  const subtext = variant === 'upgrade' ? (badge.progressLabel || badge.description) : badge.description;

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { top: insets.top + 8 }]}>
      <Animated.View
        pointerEvents="auto"
        style={[styles.card, { opacity, transform: [{ translateY }], backgroundColor: colors.surface, borderColor: rim }]}
      >
        <TouchableOpacity activeOpacity={0.9} onPress={advance} style={styles.row}>
          <Animated.View style={{ transform: [{ scale: medallionScale }] }}>
            <BadgeMedallion badge={{ ...badge, unlocked: true, progress: 1 }} size="sm" showLabel={false} />
          </Animated.View>
          <View style={{ flex: 1, marginLeft: SPACING.md }}>
            <Text style={{ color: rim, ...TYPOGRAPHY.tiny, letterSpacing: 0.6, textTransform: 'uppercase' }}>
              {headline}
            </Text>
            <Text style={{ color: colors.text, fontSize: 15, fontFamily: 'Fredoka-SemiBold', marginTop: 2 }} numberOfLines={1}>
              {badge.name}
            </Text>
            {!!subtext && (
              <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.micro, marginTop: 1 }} numberOfLines={1}>
                {subtext}
              </Text>
            )}
          </View>
        </TouchableOpacity>
        {badges.length > 1 && (
          <View style={styles.dots}>
            {badges.map((_, i) => (
              <View key={i} style={[styles.dot, { backgroundColor: i === index ? rim : `${rim}40` }]} />
            ))}
          </View>
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16, zIndex: 999, alignItems: 'center' },
  card: {
    width: '100%', maxWidth: 420, borderRadius: RADIUS.card, borderWidth: 1.5,
    paddingVertical: 10, paddingHorizontal: SPACING.md,
    shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 8,
  },
  row: { flexDirection: 'row', alignItems: 'center' },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: SPACING.xs, marginTop: SPACING.sm },
  dot: { width: 5, height: 5, borderRadius: 3 },
});
