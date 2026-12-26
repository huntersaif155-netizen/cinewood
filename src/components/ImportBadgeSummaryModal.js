import React, { useEffect, useRef } from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet, Animated } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { Sparkles, TrendingUp } from 'lucide-react-native';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import Confetti from './Confetti';

// One combined reveal instead of a stack of individual unlock modals —
// the whole point of pacing the import badge window (see
// services/badges.js) is to avoid bombarding someone with popups right
// after a bulk import, so this replaces all of that with a single "here's
// what settled" summary. Shown at most once per import (see
// markImportSummaryShown).
export default function ImportBadgeSummaryModal({ visible, newlyUnlockedCount, upgradedCount, onClose }) {
  const colors = useThemeColors();
  const scale = useRef(new Animated.Value(0.85)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) return;
    scale.setValue(0.85);
    opacity.setValue(0);
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, useNativeDriver: true, friction: 7, tension: 70 }),
      Animated.timing(opacity, { toValue: 1, duration: 260, useNativeDriver: true }),
    ]).start();
  }, [visible]);

  if (!visible) return null;
  const hasAny = (newlyUnlockedCount || 0) > 0 || (upgradedCount || 0) > 0;

  return (
    <Modal visible={visible} transparent animationType="fade">
      <BlurView intensity={60} tint="dark" style={styles.backdrop}>
        {hasAny && <Confetti />}
        <Animated.View style={{ opacity, transform: [{ scale }], width: '100%', maxWidth: 340 }}>
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={[styles.iconWrap, { backgroundColor: `${colors.primary}1A` }]}>
              <Sparkles size={26} color={colors.primary} />
            </View>

            <Text style={{ color: colors.text, fontSize: 19, fontFamily: 'Fredoka-SemiBold', textAlign: 'center', marginTop: 16 }}>
              {hasAny ? 'Your badges caught up' : "You're all caught up"}
            </Text>

            <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.bodySmall, textAlign: 'center', marginTop: 8, lineHeight: 19 }}>
              {hasAny
                ? "We finished going through what you imported."
                : "Nothing new unlocked from your import this time — your badge shelf is up to date."}
            </Text>

            {hasAny && (
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 18 }}>
                {newlyUnlockedCount > 0 && (
                  <View style={[styles.statPill, { backgroundColor: colors.bg, borderColor: colors.border }]}>
                    <Text style={{ color: colors.primary, fontSize: 22, fontFamily: 'Fredoka-SemiBold' }}>{newlyUnlockedCount}</Text>
                    <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.overline }}>
                      new badge{newlyUnlockedCount === 1 ? '' : 's'}
                    </Text>
                  </View>
                )}
                {upgradedCount > 0 && (
                  <View style={[styles.statPill, { backgroundColor: colors.bg, borderColor: colors.border }]}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <TrendingUp size={16} color={colors.primary} />
                      <Text style={{ color: colors.primary, fontSize: 22, fontFamily: 'Fredoka-SemiBold' }}>{upgradedCount}</Text>
                    </View>
                    <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.overline }}>
                      level{upgradedCount === 1 ? '' : 's'} up
                    </Text>
                  </View>
                )}
              </View>
            )}

            <TouchableOpacity activeOpacity={0.88} onPress={onClose} style={{ marginTop: 22, width: '100%' }}>
              <LinearGradient
                colors={[colors.primary, colors.secondary || colors.primary]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.cta}
              >
                <Text style={{ color: '#fff', ...TYPOGRAPHY.bodyBold }}>
                  {hasAny ? 'See my badges' : 'Got it'}
                </Text>
              </LinearGradient>
            </TouchableOpacity>
          </View>
        </Animated.View>
      </BlurView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', borderRadius: 27, borderWidth: 1, paddingVertical: 28, paddingHorizontal: 22, alignItems: 'center' },
  iconWrap: { width: 56, height: 56, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  statPill: { flex: 1, borderRadius: 14, borderWidth: 1, alignItems: 'center', paddingVertical: 12 },
  cta: { borderRadius: 15, paddingVertical: 14, alignItems: 'center' },
});
