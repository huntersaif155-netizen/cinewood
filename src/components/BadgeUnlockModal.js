import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet, Animated } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { auth } from '../services/firebase';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import BadgeMedallion from './BadgeMedallion';
import Confetti from './Confetti';
import { playConfirmSound } from '../services/sounds';

const RARITY_HEADLINE = {
  common: 'Badge unlocked',
  rare: 'Rare badge unlocked',
  epic: 'Epic badge unlocked',
  legendary: 'Legendary badge unlocked',
};

// Same color language as BadgeMedallion's RARITY map — kept separate here
// (not imported) since only the glow/gradient tones are needed, not the
// whole medallion-rendering table.
const RARITY_GLOW = {
  common: ['#5CC8FF4D', '#5CC8FF00'],
  rare: ['#B08D5733', '#B08D5700'],
  epic: ['#C77CFF59', '#C77CFF00'],
  legendary: ['#FF4C4C66', '#FF4C4C00'],
};
const RARITY_RIM = {
  common: ['#8FDCFF', '#2F84C9'],
  rare: ['#D2B48C', '#6B4F2A'],
  epic: ['#DBAEFF', '#7E3FC9'],
  legendary: ['#FFD37A', '#A80F1E'],
};

// Confetti is a genuinely celebratory, attention-grabbing effect — worth
// it exactly once, for a person's very first badge ever, and quietly
// skipped after that so it doesn't compete for attention on every
// unlock. No haptics anywhere in this flow anymore (deliberately removed,
// not an oversight) — badges: array of newly unlocked badge defs, cycles
// through one at a time if more than one unlocked at once.
export default function BadgeUnlockModal({ badges, onClose }) {
  const colors = useThemeColors();
  const [index, setIndex] = useState(0);
  const [showConfetti, setShowConfetti] = useState(false);
  const scale = useRef(new Animated.Value(0.85)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const glowScale = useRef(new Animated.Value(0.6)).current;

  const visible = !!badges && badges.length > 0;
  const badge = visible ? badges[index] : null;
  const isLast = visible && index === badges.length - 1;

  useEffect(() => {
    if (!visible || index !== 0) return;
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    const key = `first_badge_confetti_shown_${uid}`;
    AsyncStorage.getItem(key).then((shown) => {
      if (!shown) {
        setShowConfetti(true);
        AsyncStorage.setItem(key, 'true').catch(() => {});
      }
    }).catch(() => {});
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    scale.setValue(0.85);
    opacity.setValue(0);
    glowScale.setValue(0.6);
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, useNativeDriver: true, friction: 7, tension: 70 }),
      Animated.timing(opacity, { toValue: 1, duration: 260, useNativeDriver: true }),
      Animated.spring(glowScale, { toValue: 1, useNativeDriver: true, friction: 6, tension: 50 }),
    ]).start();
    playConfirmSound?.();
  }, [visible, index]);

  if (!visible) return null;

  const handleNext = () => {
    if (isLast) onClose();
    else setIndex((i) => i + 1);
  };

  const rim = RARITY_RIM[badge.rarity] || RARITY_RIM.common;
  const glow = RARITY_GLOW[badge.rarity] || RARITY_GLOW.common;

  return (
    <Modal visible={visible} transparent animationType="fade">
      <BlurView intensity={60} tint="dark" style={styles.backdrop}>
        {showConfetti && <Confetti />}
        <Animated.View style={{ opacity, transform: [{ scale }], width: '100%', maxWidth: 340, alignItems: 'center' }}>
          {/* Gradient rim: a slightly larger gradient-filled view behind a
              1.5px-inset solid card reads as a glowing metallic border
              without needing a second image asset. */}
          <LinearGradient colors={rim} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.rim}>
            <View style={[styles.card, { backgroundColor: colors.surface }]}>
              <Animated.View style={[styles.glowWrap, { transform: [{ scale: glowScale }] }]}>
                <LinearGradient colors={glow} style={styles.glow} />
              </Animated.View>

              <View style={[styles.rarityPill, { borderColor: rim[0] }]}>
                <Text style={{ color: rim[0], ...TYPOGRAPHY.overline, letterSpacing: 0.8, textTransform: 'uppercase' }}>
                  {RARITY_HEADLINE[badge.rarity] || RARITY_HEADLINE.common}
                </Text>
              </View>

              <View style={{ marginTop: 20, marginBottom: 4 }}>
                <BadgeMedallion badge={{ ...badge, unlocked: true, progress: 1 }} size="lg" showLabel={false} />
              </View>

              <Text style={{ color: colors.text, fontSize: 19, fontFamily: 'Fredoka-SemiBold', textAlign: 'center', marginTop: 14 }}>
                {badge.name}
              </Text>

              <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.bodySmall, textAlign: 'center', marginTop: 8, lineHeight: 19, paddingHorizontal: 6 }}>
                {badge.description}
              </Text>

              {badges.length > 1 && (
                <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.overline, marginTop: 12, opacity: 0.7 }}>
                  {index + 1} of {badges.length}
                </Text>
              )}

              <TouchableOpacity
                activeOpacity={0.88}
                onPress={handleNext}
                style={{ marginTop: 22, width: '100%' }}
              >
                <LinearGradient
                  colors={[colors.primary, colors.secondary || colors.primary]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.cta}
                >
                  <Text style={{ color: '#fff', ...TYPOGRAPHY.bodyBold }}>{isLast ? 'Nice!' : 'Next'}</Text>
                </LinearGradient>
              </TouchableOpacity>
            </View>
          </LinearGradient>
        </Animated.View>
      </BlurView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  rim: {
    width: '100%', borderRadius: 28, padding: 1.5,
    shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 12,
  },
  card: {
    width: '100%', borderRadius: 27, paddingVertical: 30, paddingHorizontal: 22,
    alignItems: 'center', overflow: 'hidden',
  },
  glowWrap: {
    position: 'absolute', top: -40, alignSelf: 'center', width: 220, height: 220,
  },
  glow: { width: '100%', height: '100%', borderRadius: 110 },
  rarityPill: {
    borderWidth: 1, borderRadius: 999, paddingVertical: 5, paddingHorizontal: 14,
  },
  cta: {
    borderRadius: 15, paddingVertical: 14, alignItems: 'center',
  },
});
