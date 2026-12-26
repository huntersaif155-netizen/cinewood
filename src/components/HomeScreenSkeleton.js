import React from 'react';
import { View } from 'react-native';
import { SkeletonBlock } from './Skeleton';
import { SPACING } from '../theme/tokens';

// Matches TrendingCarousel/LibraryRow/FriendsRatedRow's card dimensions so
// nothing shifts once real posters swap in.
const CARD_WIDTH = 130;
const CARD_GAP = 12;

// One section's placeholder: a title-sized block followed by a row of
// poster-shaped cards, mirroring "Trending This Week" / "Recommendations" /
// "Friends Rated Recently".
function HomeSectionSkeleton({ titleWidth = 160, subtitleWidth = null, cardCount = 4 }) {
  return (
    <View style={{ marginTop: SPACING.lg }}>
      <SkeletonBlock width={titleWidth} height={20} radius={5} />
      {subtitleWidth != null && (
        <SkeletonBlock width={subtitleWidth} height={12} radius={4} style={{ marginTop: 6 }} />
      )}
      <View style={{ flexDirection: 'row', gap: CARD_GAP, marginTop: SPACING.sm }}>
        {Array.from({ length: cardCount }).map((_, i) => (
          <View key={i} style={{ width: CARD_WIDTH }}>
            <SkeletonBlock width={CARD_WIDTH} height={CARD_WIDTH * 1.5} radius={10} />
            <SkeletonBlock width={CARD_WIDTH * 0.7} height={13} radius={4} style={{ marginTop: 6 }} />
            <SkeletonBlock width={CARD_WIDTH * 0.4} height={11} radius={4} style={{ marginTop: 3 }} />
          </View>
        ))}
      </View>
    </View>
  );
}

// Stands in for HomeScreen's whole first-paint content — shown only while
// there's no cached snapshot and the live fetch hasn't resolved yet, so a
// cold start reads as "loading" instead of a flash of "Nothing to show yet."
export default function HomeScreenSkeleton() {
  return (
    <View>
      <HomeSectionSkeleton titleWidth={180} cardCount={4} />
      <HomeSectionSkeleton titleWidth={150} subtitleWidth={110} cardCount={3} />
      <HomeSectionSkeleton titleWidth={210} subtitleWidth={180} cardCount={4} />
    </View>
  );
}
