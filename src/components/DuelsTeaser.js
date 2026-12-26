import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Swords, ChevronRight } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { SPACING, RADIUS, TYPOGRAPHY, shadow } from '../theme/tokens';
import { getOpenDuelCandidates } from '../services/duelsApi';

// Home's entry point into Duels — no spare tab slot exists for a 5th tab
// (see navigation/BottomTabBar.js's fixed 4), so this follows the same
// "teaser card on Home, full screen one tap away" pattern as
// LeaderboardTeaser rather than competing for tab-bar real estate.
//
// Silently shows the zero-state on any fetch failure (signed out, Worker
// unreachable, DUELS_API_BASE not yet pointed at a real deployment) —
// Home must never break because Duels' backend had a bad moment.
export default function DuelsTeaser({ onPress }) {
  const colors = useThemeColors();
  const [openCount, setOpenCount] = useState(null); // null = loading/unknown, never shown as "0" by mistake

  useEffect(() => {
    let cancelled = false;
    getOpenDuelCandidates()
      .then((candidates) => { if (!cancelled) setOpenCount(candidates.length); })
      .catch(() => { if (!cancelled) setOpenCount(0); });
    return () => { cancelled = true; };
  }, []);

  const hasOpen = (openCount || 0) > 0;

  return (
    <TouchableOpacity
      activeOpacity={0.88}
      onPress={() => { Haptics.selectionAsync(); onPress?.(); }}
      style={[
        { backgroundColor: colors.surface, borderRadius: RADIUS.card, padding: SPACING.base },
        shadow(colors, 'card'),
      ]}
    >
      <View className="flex-row items-center justify-between">
        <View className="flex-row items-center" style={{ gap: 6 }}>
          <Swords size={16} color={colors.lost} />
          <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.text, paddingRight: 2 }}>Duels</Text>
        </View>
        <ChevronRight size={16} color={colors.textSecondary} />
      </View>

      <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.text, marginTop: 8 }} numberOfLines={1}>
        {hasOpen
          ? `${openCount} friend${openCount === 1 ? '' : 's'} disagreed with your rating${openCount === 1 ? '' : 's'}`
          : 'See where you and friends disagree'}
      </Text>
      {hasOpen ? (
        <Text style={{ ...TYPOGRAPHY.caption, color: colors.lost, marginTop: 2 }}>Open Challenges →</Text>
      ) : null}
    </TouchableOpacity>
  );
}
