import React from 'react';
import { View, ScrollView } from 'react-native';
import { useThemeColors } from '../theme/palette';
import { SkeletonBlock } from './Skeleton';

// Mirrors BadgesScreen's real structure section-for-section (header ring
// stat, filter capsule row, "Almost There" list, featured row, 3-column
// grid) so the swap-in feels like a continuation of the same layout
// rather than a generic spinner-then-jump-cut.
export default function BadgesScreenSkeleton() {
  const colors = useThemeColors();
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: 20, paddingBottom: 48 }} scrollEnabled={false}>
      {/* Header */}
      <View style={{ alignItems: 'center', marginBottom: 20 }}>
        <SkeletonBlock width={120} height={28} radius={8} />
        <SkeletonBlock width={90} height={11} radius={6} style={{ marginTop: 8 }} />
        <SkeletonBlock width={150} height={12} radius={6} style={{ marginTop: 6 }} />
        <View style={{ width: '100%', marginTop: 16 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
            <SkeletonBlock width={110} height={13} radius={6} />
            <SkeletonBlock width={70} height={12} radius={6} />
          </View>
          <SkeletonBlock width="100%" height={8} radius={999} />
        </View>
      </View>

      {/* Filter capsules */}
      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 20 }}>
        {[70, 60, 90, 70, 90].map((w, i) => (
          <SkeletonBlock key={i} width={w} height={32} radius={999} />
        ))}
      </View>

      {/* Almost There */}
      <View style={{ marginBottom: 24 }}>
        <SkeletonBlock width={110} height={16} radius={6} style={{ marginBottom: 10 }} />
        <View style={{ borderRadius: 16, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' }}>
          {[0, 1, 2].map((i) => (
            <View
              key={i}
              style={{
                flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
                paddingVertical: 12, paddingHorizontal: 14,
                borderTopWidth: i === 0 ? 0 : 1, borderTopColor: colors.border,
              }}
            >
              <SkeletonBlock width={140} height={13} radius={6} />
              <SkeletonBlock width={36} height={13} radius={6} />
            </View>
          ))}
        </View>
      </View>

      {/* Featured row */}
      <View style={{ marginBottom: 24 }}>
        <SkeletonBlock width={80} height={16} radius={6} style={{ marginBottom: 10 }} />
        <View style={{ flexDirection: 'row', gap: 14 }}>
          {[0, 1, 2, 3].map((i) => (
            <SkeletonBlock key={i} width={50} height={50} radius={999} />
          ))}
        </View>
      </View>

      {/* Grid */}
      <SkeletonBlock width={100} height={16} radius={6} style={{ marginBottom: 14 }} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {Array.from({ length: 9 }).map((_, i) => (
          <View key={i} style={{ width: '33.33%', alignItems: 'center', marginBottom: 22 }}>
            <SkeletonBlock width={70} height={70} radius={999} />
            <SkeletonBlock width={60} height={11} radius={6} style={{ marginTop: 8 }} />
            <SkeletonBlock width={40} height={9} radius={6} style={{ marginTop: 4 }} />
          </View>
        ))}
      </View>
    </ScrollView>
  );
}
