import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { colors, radius } from '../theme/theme';

// Displays a numeric rating like "8.4" or "8.4/10"
export default function RatingBadge({ rating, showDenom = false, size = 'md' }) {
  if (!rating && rating !== 0) return null;
  const num = typeof rating === 'number' ? rating : parseFloat(rating);
  if (isNaN(num)) return null;

  const display = Number.isInteger(num) ? `${num}.0` : num.toFixed(1);
  const isSmall = size === 'sm';

  return (
    <View style={[styles.badge, isSmall && styles.badgeSm]}>
      <Text style={[styles.text, isSmall && styles.textSm]}>
        {display}
        {showDenom && <Text style={[styles.denom, isSmall && styles.denomSm]}>/10</Text>}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    backgroundColor: 'rgba(62, 166, 255, 0.12)',
    borderRadius: radius.sm,
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: 'rgba(62, 166, 255, 0.3)',
    alignSelf: 'flex-start',
  },
  badgeSm: { paddingVertical: 2, paddingHorizontal: 6 },
  text: { color: colors.accentBlue, fontWeight: '700', fontSize: 15 },
  textSm: { fontSize: 12 },
  denom: { color: colors.textSecondary, fontWeight: '400', fontSize: 13 },
  denomSm: { fontSize: 11 },
});
