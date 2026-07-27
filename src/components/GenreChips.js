import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { GENRES } from '../data/genres';
import { colors, radius, spacing } from '../theme/theme';

// selected: array of genre strings. onToggle: fn(genre)
export default function GenreChips({ selected = [], onToggle }) {
  return (
    <View style={styles.wrap}>
      {GENRES.map((g) => {
        const active = selected.includes(g);
        return (
          <TouchableOpacity
            key={g}
            onPress={() => onToggle(g)}
            style={[styles.chip, active && styles.chipActive]}
          >
            <Text style={[styles.chipText, active && styles.chipTextActive]}>{g}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginRight: spacing.sm,
    marginBottom: spacing.sm,
  },
  chipActive: {
    backgroundColor: colors.accentBlueDim,
    borderColor: colors.accentBlue,
  },
  chipText: { color: colors.textSecondary, fontSize: 13 },
  chipTextActive: { color: colors.textPrimary, fontWeight: '600' },
});
