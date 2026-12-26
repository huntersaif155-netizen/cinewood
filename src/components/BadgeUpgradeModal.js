import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet, Animated } from 'react-native';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { ArrowRight } from 'lucide-react-native';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import BadgeMedallion from './BadgeMedallion';
import { playConfirmSound } from '../services/sounds';

function romanize(n) {
  return ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'][n] || String(n);
}

// badges: array of upgraded progressive-badge results (from
// evaluateBadgeProgress/checkAndAwardBadges's `upgraded` array — each has
// { ...badgeDef, level, previousLevel, progressLabel, name, ... }).
// Deliberately a different shape/copy from BadgeUnlockModal — "an existing
// achievement evolved", not "you found something new".
export default function BadgeUpgradeModal({ badges, onClose }) {
  const colors = useThemeColors();
  const [index, setIndex] = useState(0);
  const scale = useRef(new Animated.Value(0.7)).current;

  const visible = !!badges && badges.length > 0;
  const badge = visible ? badges[index] : null;
  const isLast = visible && index === badges.length - 1;

  useEffect(() => {
    if (!visible) return;
    scale.setValue(0.7);
    Animated.spring(scale, { toValue: 1, useNativeDriver: true, friction: 6, tension: 60 }).start();
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    playConfirmSound?.();
  }, [visible, index]);

  if (!visible) return null;

  const handleNext = () => {
    Haptics.selectionAsync();
    if (isLast) onClose();
    else setIndex((i) => i + 1);
  };

  return (
    <Modal visible={visible} transparent animationType="fade">
      <BlurView intensity={50} tint="dark" style={styles.backdrop}>
        <Animated.View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border, transform: [{ scale }] }]}>
          <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.captionBold, letterSpacing: 0.5, textTransform: 'uppercase' }}>
            Badge Upgraded
          </Text>

          <View style={{ marginTop: 18, marginBottom: 6 }}>
            <BadgeMedallion badge={{ ...badge, unlocked: true, progress: 1 }} size="lg" showLabel={false} />
          </View>

          <Text style={{ color: colors.text, fontSize: 17, fontFamily: 'Nunito-Bold', textAlign: 'center', marginTop: 10, textTransform: 'uppercase', letterSpacing: 0.5 }}>
            {badge.name}
          </Text>

          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8, gap: 8 }}>
            <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.bodySmallBold }}>
              LEVEL {romanize(badge.previousLevel)}
            </Text>
            <ArrowRight size={16} color={colors.textSecondary} />
            <Text style={{ color: colors.text, ...TYPOGRAPHY.bodySmallBold }}>
              LEVEL {romanize(badge.level)}
            </Text>
          </View>

          {badge.progressLabel && (
            <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, marginTop: 6 }}>
              {badge.progressLabel}
            </Text>
          )}

          {badge.nextUnlocks && (
            <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, textAlign: 'center', marginTop: 10, paddingHorizontal: 8 }}>
              Next: {badge.nextUnlocks}
            </Text>
          )}

          {badges.length > 1 && (
            <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.micro, marginTop: 10 }}>
              {index + 1} of {badges.length}
            </Text>
          )}

          <TouchableOpacity
            activeOpacity={0.85}
            onPress={handleNext}
            style={{ marginTop: 20, backgroundColor: colors.primary, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 32 }}
          >
            <Text style={{ color: '#fff', ...TYPOGRAPHY.bodySmallBold }}>{isLast ? 'Nice!' : 'Next'}</Text>
          </TouchableOpacity>
        </Animated.View>
      </BlurView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: {
    width: '100%', maxWidth: 340, borderRadius: 24, borderWidth: 1,
    paddingVertical: 28, paddingHorizontal: 20, alignItems: 'center',
  },
});
