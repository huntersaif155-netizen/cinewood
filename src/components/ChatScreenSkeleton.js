import React from 'react';
import { View } from 'react-native';
import { useThemeColors } from '../theme/palette';
import { SPACING, RADIUS } from '../theme/tokens';
import { SkeletonBlock } from './Skeleton';

// Widths/alignment for each placeholder row — a fixed, varied pattern
// (not randomized on every render) so it reads as "a chat's worth of
// messages," alternating sides the way a real back-and-forth
// conversation actually looks, rather than a uniform stack of bars.
const ROWS = [
  { mine: false, width: '55%' },
  { mine: false, width: '38%' },
  { mine: true, width: '62%' },
  { mine: false, width: '46%' },
  { mine: true, width: '40%' },
  { mine: true, width: '52%' },
  { mine: false, width: '60%' },
];

function BubbleRow({ mine, width }) {
  return (
    <View style={{ alignItems: mine ? 'flex-end' : 'flex-start', marginBottom: SPACING.sm }}>
      <SkeletonBlock width={width} height={38} radius={RADIUS.lg} />
    </View>
  );
}

export default function ChatScreenSkeleton() {
  return (
    <View style={{ flex: 1, padding: SPACING.base, paddingTop: SPACING.lg }}>
      {ROWS.map((row, i) => (
        <BubbleRow key={i} mine={row.mine} width={row.width} />
      ))}
    </View>
  );
}
