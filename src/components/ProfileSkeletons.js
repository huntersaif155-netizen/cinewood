import React from 'react';
import { View } from 'react-native';
import { SkeletonBlock } from './Skeleton';

// A single stat's placeholder — number-sized block stacked over a
// label-sized block, matching StatNumber's layout so nothing shifts when
// the real number swaps in.
export function StatSkeleton() {
  return (
    <View style={{ alignItems: 'center', gap: 6 }}>
      <SkeletonBlock width={28} height={18} radius={5} />
      <SkeletonBlock width={54} height={10} radius={4} />
    </View>
  );
}

// Stands in for the bio text lines only — the display name above it
// renders synchronously (it's already on the local auth object), so it
// never needs a placeholder of its own.
export function BioSkeleton() {
  return (
    <View style={{ marginTop: 8, gap: 6 }}>
      <SkeletonBlock width={200} height={12} radius={4} />
      <SkeletonBlock width={140} height={12} radius={4} />
    </View>
  );
}

// Stands in for the "Your Taste" card — title + a row of chip-shaped
// blocks — until myRatings has loaded and there's real genre/fun-fact
// data to derive it from.
export function TasteCardSkeleton({ colors }) {
  return (
    <View
      style={{
        borderRadius: 16, borderWidth: 1, padding: 14, marginBottom: 20,
        backgroundColor: colors.surface, borderColor: colors.border,
      }}
    >
      <SkeletonBlock width={90} height={13} radius={4} style={{ marginBottom: 10 }} />
      <View style={{ flexDirection: 'row', gap: 6 }}>
        <SkeletonBlock width={62} height={22} radius={999} />
        <SkeletonBlock width={78} height={22} radius={999} />
        <SkeletonBlock width={54} height={22} radius={999} />
      </View>
    </View>
  );
}

// Stands in for RatingHistogram — same card shape (14 radius, bordered),
// with a row of bars at varied heights so it reads as "a chart" rather
// than a blank rectangle.
export function HistogramSkeleton({ colors }) {
  const bars = [0.4, 0.65, 0.9, 0.55, 0.75, 0.35, 0.6, 0.45, 0.8, 0.5];
  return (
    <View
      style={{
        borderRadius: 14, borderWidth: 1, padding: 14, marginBottom: 20, height: 130,
        backgroundColor: colors.surface, borderColor: colors.border,
        flexDirection: 'row', alignItems: 'flex-end', gap: 6,
      }}
    >
      {bars.map((h, i) => (
        <SkeletonBlock key={i} width={18} height={Math.round(70 * h)} radius={4} style={{ flex: 1 }} />
      ))}
    </View>
  );
}

// A horizontal row of poster-shaped placeholders, matching whatever
// poster width the caller's grid is using — reused for both the ratings
// preview row and the watchlist preview row.
export function PosterRowSkeleton({ posterWidth, count = 5, gap = 10 }) {
  return (
    <View style={{ flexDirection: 'row', gap }}>
      {Array.from({ length: count }).map((_, i) => (
        <View key={i} style={{ width: posterWidth }}>
          <SkeletonBlock width={posterWidth} height={posterWidth * 1.5} radius={12} />
          <SkeletonBlock width={posterWidth * 0.7} height={10} radius={4} style={{ marginTop: 4 }} />
        </View>
      ))}
    </View>
  );
}
