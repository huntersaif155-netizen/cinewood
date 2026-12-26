import React from 'react';
import { View, Text } from 'react-native';
import { useThemeColors } from '../../theme/palette';
import styles from './styles';

export default function InfoPill({ icon: Icon, label }) {
  const colors = useThemeColors();
  if (!label) return null;
  return (
    <View style={[styles.infoPill, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
      <Icon size={12} color={colors.textSecondary} />
      <Text style={[styles.infoPillText, { color: colors.textSecondary }]}>{label}</Text>
    </View>
  );
}
