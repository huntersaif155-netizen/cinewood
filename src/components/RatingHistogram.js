import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { colors, spacing, radius } from '../theme/theme';

// ratings: array of rating docs, each with a `.stars` number (1-10, possibly decimal)
export default function RatingHistogram({ ratings }) {
  if (!ratings || ratings.length === 0) return null;

  const buckets = Array.from({ length: 10 }, () => 0);
  ratings.forEach((r) => {
    const bucket = Math.min(10, Math.max(1, Math.round(r.stars))) - 1;
    buckets[bucket] += 1;
  });
  const max = Math.max(...buckets, 1);

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>Rating Distribution</Text>
      <View style={styles.barsRow}>
        {buckets.map((count, i) => {
          const heightPct = (count / max) * 100;
          return (
            <View key={i} style={styles.barCol}>
              <View style={styles.barTrack}>
                <View style={[styles.barFill, { height: `${heightPct}%` }]} />
              </View>
              <Text style={styles.barLabel}>{i + 1}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const BAR_TRACK_HEIGHT = 70;

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  title: { color: colors.textPrimary, fontWeight: '700', fontSize: 14, marginBottom: spacing.sm },
  barsRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  barCol: { alignItems: 'center', flex: 1 },
  barTrack: {
    width: '60%',
    height: BAR_TRACK_HEIGHT,
    justifyContent: 'flex-end',
    backgroundColor: colors.surfaceElevated,
    borderRadius: 4,
    overflow: 'hidden',
  },
  barFill: { width: '100%', backgroundColor: colors.accentBlue, borderRadius: 4 },
  barLabel: { color: colors.textSecondary, fontSize: 10, marginTop: 4 },
});