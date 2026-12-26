import React from 'react';
import { TouchableOpacity, Alert } from 'react-native';
import { Info } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';

// Small (!) affordance that shows an explanation on tap instead of the
// screen permanently carrying a line of instructional copy. Used across
// the Duels screens in place of always-visible "here's how this works"
// text (see ArenaScreen, DuelDetailScreen, JudgeDirectoryScreen,
// JudgeProfileScreen) — keeps the screen's default state clean while the
// explanation stays one tap away for anyone who wants it.
export default function InfoButton({ title, message, size = 16, style }) {
  const colors = useThemeColors();
  return (
    <TouchableOpacity
      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
      onPress={() => { Haptics.selectionAsync(); Alert.alert(title, message); }}
      style={style}
    >
      <Info size={size} color={colors.textSecondary} />
    </TouchableOpacity>
  );
}
