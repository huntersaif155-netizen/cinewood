import ListRow from './ui/ListRow';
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

// Home's version of the leaderboard, just enough to glance at, the whole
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

  const subtitle = loading
    ? 'Loading...'
    : leader
      ? `${leader.name} leads with ${category.formatValue(leader.value)}`
      : 'Not enough activity yet.';

  return (
    <ListRow
      Icon={Trophy}
      label="Leaderboard"
      subtitle={subtitle}
      onPress={() => { Haptics.selectionAsync(); onPress?.(); }}
    />
  );
}
