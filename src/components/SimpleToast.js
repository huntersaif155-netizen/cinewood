import React, { useEffect, useRef } from 'react';
import { View, Text, Animated, StyleSheet } from 'react-native';
import * as Icons from 'lucide-react-native';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';

const DEFAULT_AUTO_DISMISS_MS = 1100;

// message: { icon?: lucide icon name, title, subtitle? } | null
export default function SimpleToast({ message, onClose, durationMs = DEFAULT_AUTO_DISMISS_MS }) {
  const colors = useThemeColors();
  const translateY = useRef(new Animated.Value(-80)).current;
  const timerRef = useRef(null);

  useEffect(() => {
    if (!message) return;
    translateY.setValue(-80);
    Animated.spring(translateY, { toValue: 0, useNativeDriver: true, friction: 8, tension: 120 }).start();
    timerRef.current = setTimeout(dismiss, durationMs);
    return () => clearTimeout(timerRef.current);
  }, [message?.title, message?.subtitle]);

  const dismiss = () => {
    clearTimeout(timerRef.current);
    Animated.timing(translateY, { toValue: -80, duration: 150, useNativeDriver: true }).start(() => onClose?.());
  };

  if (!message) return null;
  const Icon = Icons[message.icon] || Icons.CheckCircle2;

  return (
    <Animated.View style={[styles.wrap, { transform: [{ translateY }] }]} pointerEvents="none">
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={[styles.iconBubble, { backgroundColor: colors.bg }]}>
          <Icon size={17} color={colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, ...TYPOGRAPHY.captionBold }}>{message.title}</Text>
          {message.subtitle && (
            <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, marginTop: 2 }}>{message.subtitle}</Text>
          )}
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', top: 54, left: 16, right: 16, zIndex: 50 },
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, borderWidth: 1,
    padding: 12, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 6,
  },
  iconBubble: { width: 34, height: 34, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
});
