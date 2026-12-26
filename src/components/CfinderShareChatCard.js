import React, { useEffect, useRef } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Animated } from 'react-native';
import { Clapperboard, ArrowRight } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';

// The card dropped into a chat when someone shares Cfinder results (see
// shareCfinderResult in services/cfinder.js). Only a compact snapshot —
// tapping opens CfinderSharedResultScreen, which reads the real
// cfinderShares/{shareId} doc (handles the 5-day expiry there, not here).
export default function CfinderShareChatCard({ message, navigation }) {
  const colors = useThemeColors();
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(0.92)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 240, useNativeDriver: true }),
      Animated.spring(scaleAnim, { toValue: 1, useNativeDriver: true, speed: 22, bounciness: 8 }),
    ]).start();
  }, []);

  const handlePress = () => {
    Haptics.selectionAsync();
    navigation.navigate('CfinderSharedResult', { shareId: message.shareId });
  };

  return (
    <Animated.View style={{ opacity: fadeAnim, transform: [{ scale: scaleAnim }], maxWidth: '88%' }}>
      <TouchableOpacity
        activeOpacity={0.88}
        onPress={handlePress}
        style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
      >
        <View style={[styles.iconWrap, { backgroundColor: `${colors.primary}22` }]}>
          <Clapperboard size={20} color={colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
            🎬 Cinewood Cfinder picks
          </Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]} numberOfLines={1}>
            {message.pickCount} title{message.pickCount === 1 ? '' : 's'} for movie night — tap to see
          </Text>
        </View>
        <ArrowRight size={16} color={colors.textSecondary} />
      </TouchableOpacity>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    borderRadius: 16, borderWidth: 1, padding: 12,
  },
  iconWrap: { width: 40, height: 40, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  title: { ...TYPOGRAPHY.bodySmallBold },
  subtitle: { ...TYPOGRAPHY.caption, marginTop: 2 },
});
