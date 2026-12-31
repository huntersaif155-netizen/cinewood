import React from 'react';
import { View } from 'react-native';
import { SkeletonBlock } from './Skeleton';

// Mirrors the Watchlist and Ratings grids: search bar, filter line, then
// three posters a row. Each tile flexes, so rounding can never wrap the third.
export default function PosterGridSkeleton({ padding = 20, gap = 10, rows = 4 }) {
  return (
    <View style={{ padding, gap }}>
      <View style={{ marginBottom: 4 - gap }}>
        <SkeletonBlock width="100%" height={44} radius={22} style={{ marginBottom: 12 }} />
        <SkeletonBlock width={110} height={16} radius={6} style={{ marginBottom: 16 }} />
      </View>
      {Array.from({ length: rows }, (_, r) => (
        <View key={r} style={{ flexDirection: 'row', gap }}>
          {[0, 1, 2].map((c) => (
            <View key={c} style={{ flex: 1, aspectRatio: 2 / 3 }}>
              <SkeletonBlock width="100%" height="100%" radius={12} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
