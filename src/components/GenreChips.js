import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { GENRES } from '../data/genres';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';

// selected: array of genre strings. onToggle: fn(genre)
export default function GenreChips({ selected = [], onToggle }) {
  const colors = useThemeColors();
  return (
    <View style={styles.wrap}>
      {GENRES.map((g) => {
        const active = selected.includes(g);
        return (
          <TouchableOpacity
            key={g}
            onPress={() => onToggle(g)}
            style={[
              styles.chip,
              { borderColor: colors.surface, backgroundColor: colors.surface },
              active && { backgroundColor: `${colors.primary}1F`, borderColor: colors.primary },
            ]}
          >
            <Text style={[styles.chipText, { color: colors.textSecondary }, active && { color: colors.primary, ...TYPOGRAPHY.captionBold }]}>{g}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    marginRight: 8,
    marginBottom: 8,
  },
  chipText: { ...TYPOGRAPHY.caption },
});
