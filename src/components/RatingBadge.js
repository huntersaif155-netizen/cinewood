import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';

// Displays a numeric rating like "8.4" or "8.4/10"
export default function RatingBadge({ rating, showDenom = false, size = 'md' }) {
  const colors = useThemeColors();
  if (!rating && rating !== 0) return null;
  const num = typeof rating === 'number' ? rating : parseFloat(rating);
  if (isNaN(num)) return null;

  const display = Number.isInteger(num) ? `${num}.0` : num.toFixed(1);
  const isSmall = size === 'sm';

  return (
    <View
      style={[
        styles.badge, isSmall && styles.badgeSm,
        { backgroundColor: `${colors.primary}1F`, borderColor: `${colors.primary}4D` },
      ]}
    >
      <Text style={[styles.text, isSmall && styles.textSm, { color: colors.primary }]}>
        {display}
        {showDenom && (
          <Text style={[styles.denom, isSmall && styles.denomSm, { color: colors.textSecondary }]}>/10</Text>
        )}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    borderRadius: 8, paddingVertical: 3, paddingHorizontal: 8,
    borderWidth: 1, alignSelf: 'flex-start',
  },
  badgeSm: { paddingVertical: 2, paddingHorizontal: 6 },
  text: { ...TYPOGRAPHY.titleSmall },
  textSm: { fontSize: 12, lineHeight: 16 },
  denom: { ...TYPOGRAPHY.caption },
  denomSm: { fontSize: 11, lineHeight: 14 },
});
