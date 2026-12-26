import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { Trophy, ChevronRight } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { SPACING, RADIUS, TYPOGRAPHY, shadow } from '../theme/tokens';
import { LEADERBOARD_CATEGORIES, getLeaderboard } from '../services/leaderboard';

function initialOf(name) {
  return (name || '?').trim().charAt(0).toUpperCase() || '?';
}

function MiniAvatar({ uri, name, colors, size, offset }) {
  const inner = uri ? (
    <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2 }} contentFit="cover" cachePolicy="memory-disk" />
  ) : (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#fff', fontFamily: 'Nunito-Bold', fontSize: size * 0.4 }}>{initialOf(name)}</Text>
    </View>
  );
  return (
    <View style={{ marginLeft: offset ? -size * 0.35 : 0, borderRadius: (size + 4) / 2, borderWidth: 2, borderColor: colors.surface }}>
      {inner}
    </View>
  );
}

// Home's version of the leaderboard — just enough to glance at, the whole
// card taps through to LeaderboardScreen for the real thing (category
// tabs, the full top-100, "your rank"). Not a shrunk-down copy of the
// full component; a genuinely different, minimal view for a screen this
// size actually has room for.
export default function LeaderboardTeaser({ onPress }) {
  const colors = useThemeColors();
  const [loading, setLoading] = useState(true);
  const [top3, setTop3] = useState([]);
  const category = LEADERBOARD_CATEGORIES[0];

  useEffect(() => {
    getLeaderboard(category.key).then((list) => setTop3(list.slice(0, 3))).catch(() => setTop3([])).finally(() => setLoading(false));
  }, []);

  const leader = top3[0];

  return (
    <TouchableOpacity
      activeOpacity={0.88}
      onPress={() => { Haptics.selectionAsync(); onPress?.(); }}
      style={[
        { backgroundColor: colors.surface, borderRadius: RADIUS.card, padding: SPACING.base, flex: 1 },
        shadow(colors, 'card'),
      ]}
    >
      <View className="flex-row items-center justify-between" style={{ marginBottom: 10 }}>
        <View className="flex-row items-center" style={{ gap: 6 }}>
          <Trophy size={16} color={colors.primary} />
          {/* Last glyph was getting clipped on Android (custom-font text
              flush against the card edge) — see the matching note on the
              Cinetune pill in ExploreScreen.js for the full explanation. */}
          <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.text, paddingRight: 2 }}>Leaderboard</Text>
        </View>
        <ChevronRight size={16} color={colors.textSecondary} />
      </View>

      {loading ? (
        <ActivityIndicator color={colors.primary} />
      ) : leader ? (
        <>
          <View className="flex-row items-center" style={{ marginBottom: 8 }}>
            {top3.map((e, i) => <MiniAvatar key={e.uid} uri={e.photoURL} name={e.name} colors={colors} size={34} offset={i > 0} />)}
          </View>
          <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.text }} numberOfLines={1}>
            🥇 {leader.name}
          </Text>
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }} numberOfLines={1}>
            {category.formatValue(leader.value)}
          </Text>
        </>
      ) : (
        <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>Not enough activity yet.</Text>
      )}
    </TouchableOpacity>
  );
}
