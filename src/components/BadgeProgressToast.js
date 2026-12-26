import React, { useEffect, useRef } from 'react';
import { View, Text, Animated, TouchableOpacity, StyleSheet } from 'react-native';
import * as Icons from 'lucide-react-native';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';

const DEFAULT_AUTO_DISMISS_MS = 1100;

// badge: { name, icon, progress, progressLabel } — either the single
// "closest to unlocking" badge (checkAndAwardBadges's `nearMiss`) or one
// entry drained from a useBadgeProgressQueue, which re-mounts this with
// the next badge as soon as onClose fires. durationMs controls how long
// it stays up before auto-dismissing — 2s when driven by the queue so
// several badges from one activity page through briskly.
export default function BadgeProgressToast({ badge, onClose, onPress, durationMs = DEFAULT_AUTO_DISMISS_MS }) {
  const colors = useThemeColors();
  const translateY = useRef(new Animated.Value(-80)).current;
  const timerRef = useRef(null);

  useEffect(() => {
    if (!badge) return;
    translateY.setValue(-80);
    Animated.spring(translateY, { toValue: 0, useNativeDriver: true, friction: 8, tension: 120 }).start();
    timerRef.current = setTimeout(dismiss, durationMs);
    return () => clearTimeout(timerRef.current);
  }, [badge?.id, badge?.progressLabel]);

  const dismiss = () => {
    clearTimeout(timerRef.current);
    Animated.timing(translateY, { toValue: -80, duration: 150, useNativeDriver: true }).start(() => onClose?.());
  };

  if (!badge) return null;
  const Icon = Icons[badge.icon] || Icons.Award;
  const [current, target] = (badge.progressLabel || '').split('/');
  const remaining = target ? Math.max(0, Number(target) - Number(current)) : null;

  return (
    <Animated.View style={[styles.wrap, { transform: [{ translateY }] }]} pointerEvents="box-none">
      <TouchableOpacity
        activeOpacity={0.9}
        onPress={() => { dismiss(); onPress?.(badge); }}
        style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
      >
        <View style={[styles.iconBubble, { backgroundColor: colors.bg }]}>
          <Icon size={18} color={colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, ...TYPOGRAPHY.captionBold }}>{badge.name}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
            <View style={{ flex: 1, height: 6, borderRadius: 999, backgroundColor: colors.bg, overflow: 'hidden' }}>
              <View style={{ width: `${Math.round((badge.progress || 0) * 100)}%`, height: '100%', backgroundColor: colors.primary, borderRadius: 999 }} />
            </View>
            <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.overline }}>{badge.progressLabel}</Text>
          </View>
          {remaining != null && (
            <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.micro, marginTop: 2 }}>
              {remaining === 0 ? 'Almost there!' : `${remaining} more to unlock`}
            </Text>
          )}
        </View>
      </TouchableOpacity>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', top: 54, left: 16, right: 16, zIndex: 50 },
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, borderWidth: 1,
    padding: 12, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 6,
  },
  iconBubble: { width: 36, height: 36, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
});
