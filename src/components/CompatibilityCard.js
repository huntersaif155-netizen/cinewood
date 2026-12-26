import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { ChevronRight, Sparkles } from 'lucide-react-native';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';

// Compact summary of getTasteCompatibility()'s output, meant to sit right
// on a friend/stranger's profile. Deliberately shows only a few numbers +
// a couple of short lists so it doesn't crowd the profile, tapping it
// opens the full CompatibilityScreen for everything else.
export default function CompatibilityCard({ compatibility, otherName, onPress }) {
  const colors = useThemeColors();
  if (!compatibility) return null;

  const {
    tasteMatchPercent, label, favoriteGenresInCommon,
    moviesBothRatedHighly, biggestDisagreements, onlyTheyWatched, onlyYouWatched,
  } = compatibility;

  const genreNames = favoriteGenresInCommon.slice(0, 3).map((g) => g.genre);
  const bothLovedNames = moviesBothRatedHighly.slice(0, 2).map((m) => m.name);
  const disagreementNames = biggestDisagreements.slice(0, 2).map((m) => m.name);

  return (
    <TouchableOpacity activeOpacity={0.85} onPress={onPress}>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
        <View style={styles.topRow}>
          <View style={styles.matchWrap}>
            <View style={[styles.matchCircle, { borderColor: colors.primary }]}>
              <Text style={[styles.matchPct, { color: colors.primary }]}>
                {tasteMatchPercent != null ? `${tasteMatchPercent}%` : '-'}
              </Text>
            </View>
            <View>
              <View style={styles.labelRow}>
                <Sparkles size={13} color={colors.primary} />
                <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
              </View>
              <Text style={[styles.sub, { color: colors.textSecondary }]}>Taste Match with {otherName}</Text>
            </View>
          </View>
          <ChevronRight size={18} color={colors.textSecondary} />
        </View>

        {genreNames.length > 0 && (
          <View style={styles.chipsRow}>
            {genreNames.map((g) => (
              <View key={g} style={[styles.chip, { backgroundColor: `${colors.primary}1A`, borderColor: colors.border }]}>
                <Text style={[styles.chipText, { color: colors.primary }]}>{g}</Text>
              </View>
            ))}
          </View>
        )}

        {(bothLovedNames.length > 0 || disagreementNames.length > 0) && (
          <View style={styles.factsBlock}>
            {bothLovedNames.length > 0 && (
              <Text style={[styles.fact, { color: colors.textSecondary }]} numberOfLines={1}>
                <Text style={{ color: colors.success, fontFamily: 'Nunito-Bold' }}>You both loved </Text>
                {bothLovedNames.join(', ')}
              </Text>
            )}
            {disagreementNames.length > 0 && (
              <Text style={[styles.fact, { color: colors.textSecondary }]} numberOfLines={1}>
                <Text style={{ color: colors.lost, fontFamily: 'Nunito-Bold' }}>Biggest disagreement: </Text>
                {disagreementNames.join(', ')}
              </Text>
            )}
          </View>
        )}

        <View style={[styles.watchGapRow, { borderTopColor: colors.border }]}>
          <Text style={[styles.watchGapText, { color: colors.textSecondary }]}>
            {onlyTheyWatched.length} title{onlyTheyWatched.length === 1 ? '' : 's'} only {otherName} has seen
          </Text>
          <Text style={[styles.watchGapText, { color: colors.textSecondary }]}>
            {onlyYouWatched.length} only you've seen
          </Text>
        </View>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16, borderWidth: 1, padding: 16, marginBottom: 24,
  },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  matchWrap: { flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1 },
  matchCircle: {
    width: 52, height: 52, borderRadius: 26, borderWidth: 2,
    alignItems: 'center', justifyContent: 'center',
  },
  matchPct: { fontFamily: 'Fredoka-SemiBold', fontSize: 14 },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  label: { fontFamily: 'Fredoka-SemiBold', fontSize: 16 },
  sub: { ...TYPOGRAPHY.caption, marginTop: 1 },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  chip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1 },
  chipText: { ...TYPOGRAPHY.overline },
  factsBlock: { marginTop: 12, gap: 4 },
  fact: { ...TYPOGRAPHY.caption },
  watchGapRow: {
    flexDirection: 'row', justifyContent: 'space-between',
    marginTop: 12, paddingTop: 12, borderTopWidth: 1,
  },
  watchGapText: { ...TYPOGRAPHY.micro },
});
