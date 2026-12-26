import React from 'react';
import { View } from 'react-native';
import { useThemeColors } from '../theme/palette';
import { RADIUS, SPACING } from '../theme/tokens';
import { SkeletonBlock } from './Skeleton';

// Matches HeroPick's own HERO_HEIGHT exactly — the whole point is that
// swapping this for the real card never changes the layout height, so
// nothing below it (Leaderboard/Friends) has to move when it does.
const HERO_HEIGHT = 240;

export function HeroPickSkeleton() {
  const colors = useThemeColors();
  return (
    <View style={{ height: HERO_HEIGHT, borderRadius: RADIUS.card, overflow: 'hidden', backgroundColor: colors.surface }}>
      <View style={{ position: 'absolute', bottom: SPACING.base, left: SPACING.base, right: SPACING.base }}>
        <SkeletonBlock width="70%" height={20} radius={6} style={{ marginBottom: 10 }} />
        <SkeletonBlock width="45%" height={14} radius={6} />
      </View>
    </View>
  );
}

export function HomeProgressCardSkeleton() {
  const colors = useThemeColors();
  return (
    <View style={{ backgroundColor: colors.surface, borderRadius: RADIUS.card, padding: SPACING.base }}>
      <View className="flex-row items-center justify-between" style={{ marginBottom: 10 }}>
        <SkeletonBlock width={160} height={18} radius={6} />
        <SkeletonBlock width={70} height={14} radius={6} />
      </View>
      <View className="flex-row items-center justify-between" style={{ marginBottom: 6 }}>
        <SkeletonBlock width={90} height={13} radius={6} />
        <SkeletonBlock width={32} height={13} radius={6} />
      </View>
      <SkeletonBlock width="100%" height={8} radius={999} />
    </View>
  );
}
