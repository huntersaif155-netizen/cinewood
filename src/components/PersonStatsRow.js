import React from 'react';
import { View, Text } from 'react-native';
import { Star } from 'lucide-react-native';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, RADIUS, SPACING } from '../theme/tokens';
import { SkeletonBlock } from './Skeleton';

function Cell({ value, label, colors, icon }) {
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
        <Text style={{ fontFamily: 'Nunito-Bold', fontSize: 18, color: colors.text }}>{value}</Text>
        {icon}
      </View>
      <Text style={{ ...TYPOGRAPHY.overline, color: colors.textSecondary, marginTop: 1 }}>{label}</Text>
    </View>
  );
}

// Stats strip for a person: titles featured in, movie/show split, and (full
// size only) the average TMDb score of their work. Under it, a quiet line
// with their active years and how many of their titles the viewer has rated.
// `compact` is the peek variant (three cells, no TMDb average).
export default function PersonStatsRow({ stats, ratedCount, loading, compact = false }) {
  const colors = useThemeColors();

  if (loading) {
    return (
      <View style={{ flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.md, alignSelf: 'stretch' }}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={{ flex: 1, alignItems: 'center', gap: 6 }}>
            <SkeletonBlock width={34} height={18} radius={6} />
            <SkeletonBlock width={44} height={9} radius={4} />
          </View>
        ))}
      </View>
    );
  }
  if (!stats || !stats.total) return null;

  const active = stats.firstYear && stats.lastYear
    ? (stats.firstYear === stats.lastYear ? `Active in ${stats.firstYear}` : `Active ${stats.firstYear} to ${stats.lastYear}`)
    : null;

  return (
    <View style={{ alignSelf: 'stretch', marginTop: SPACING.md }}>
      <View
        style={{
          flexDirection: 'row', paddingVertical: SPACING.sm + 2, borderRadius: RADIUS.md,
          backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border,
        }}
      >
        <Cell value={stats.total} label="TITLES" colors={colors} />
        <Cell value={stats.movies} label="MOVIES" colors={colors} />
        <Cell value={stats.shows} label="SHOWS" colors={colors} />
        {!compact && stats.avgRating != null && (
          <Cell
            value={stats.avgRating}
            label="AVG SCORE"
            colors={colors}
            icon={<Star size={12} color={colors.secondary} fill={colors.secondary} />}
          />
        )}
      </View>
      {(!!active || ratedCount > 0) && (
        <View style={{ alignItems: 'center', marginTop: SPACING.sm, gap: 2 }}>
          {!!active && <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>{active}</Text>}
          {ratedCount > 0 && (
            <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.primary }}>
              You have rated {ratedCount} of their titles
            </Text>
          )}
        </View>
      )}
    </View>
  );
}
