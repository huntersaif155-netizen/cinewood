import React, { useState, useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { SPACING, TYPOGRAPHY } from '../theme/tokens';
import LibraryRow from './LibraryRow';

/**
 * Home used to stack up to MAX_GENRE_ROWS (3) nearly-identical carousels
 * back to back ("Top rated in Action", "Top rated in Comedy", "Top rated
 * in Drama") — the exact "same row shape repeated" problem. This collapses
 * them into one section with a chip switcher instead; the underlying data
 * (services/recommendations.js's genreRows) is unchanged, all three are
 * already fetched, so switching is instant and reads zero extra data.
 */
function GenreSwitcher({ rows, onSelect }) {
  const colors = useThemeColors();
  const [active, setActive] = useState(0);

  // If a fresh load comes back with fewer rows than the currently-selected
  // index (e.g. after pull-to-refresh with new data), fall back to the
  // first row instead of pointing at nothing.
  useEffect(() => {
    if (active >= rows.length) setActive(0);
  }, [rows.length]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!rows || rows.length === 0) return null;
  const current = rows[Math.min(active, rows.length - 1)];

  return (
    <View>
      <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.captionBold }}>
        More in {current.genre}
      </Text>

      {rows.length > 1 && (
        <View style={styles.chipRow}>
          {rows.map((row, index) => {
            const isActive = index === active;
            return (
              <TouchableOpacity
                key={row.genre}
                onPress={() => { Haptics.selectionAsync(); setActive(index); }}
                style={[
                  styles.chip,
                  { borderColor: colors.border, backgroundColor: colors.surface },
                  isActive && { backgroundColor: `${colors.primary}1F`, borderColor: colors.primary },
                ]}
              >
                <Text style={[styles.chipText, { color: colors.textSecondary }, isActive && { color: colors.primary, fontFamily: 'Nunito-Bold' }]}>
                  {row.genre}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      <View style={{ marginTop: SPACING.sm }}>
        <LibraryRow items={current.items} onSelect={onSelect} />
      </View>
    </View>
  );
}

export default React.memo(GenreSwitcher);

const styles = StyleSheet.create({
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: SPACING.sm - 2 },
  chip: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    marginRight: 8,
    marginBottom: 8,
  },
  chipText: { ...TYPOGRAPHY.caption },
});
