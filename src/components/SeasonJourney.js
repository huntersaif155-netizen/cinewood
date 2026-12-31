import React from 'react';
import { View, Text, ScrollView } from 'react-native';
import { Play, Plus } from 'lucide-react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import PressScale from './PressScale';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, SPACING } from '../theme/tokens';

const BAR = 64;

// The show's shape at a glance: one column per season, as tall as your score,
// with dashed columns for the seasons still waiting.
export default function SeasonJourney({ rated, remaining, scores = {}, onPress }) {
  const colors = useThemeColors();
  const seasons = [...rated, ...remaining].sort((a, b) => a - b);
  const next = Math.min(...remaining);
  const scroll = seasons.length > 7;
  const best = Math.max(...rated.map((n) => Number(scores[n]) || 0));

  const columns = seasons.map((n, i) => {
    const waiting = remaining.includes(n);
    const score = Number(scores[n]) || 0;
    return (
      <Animated.View key={n} entering={FadeInDown.delay(Math.min(i, 8) * 45).duration(260)} style={scroll ? { width: 44 } : { flex: 1 }}>
        <PressScale onPress={onPress} accessibilityLabel={waiting ? `Season ${n}, not rated` : `Season ${n}, rated ${score}`}>
          <Text style={{ ...TYPOGRAPHY.captionBold, textAlign: 'center', color: waiting ? colors.primary : colors.text, marginBottom: 6 }}>
            {waiting || !score ? ' ' : score.toFixed(1)}
          </Text>
          <View style={[
            { height: BAR, borderRadius: 12, justifyContent: 'flex-end', overflow: 'hidden', backgroundColor: `${colors.primary}14` },
            waiting && { borderWidth: 1.5, borderStyle: 'dashed', borderColor: n === next ? colors.primary : `${colors.primary}55`, justifyContent: 'center', alignItems: 'center' },
          ]}>
            {waiting
              ? <Plus size={18} color={colors.primary} />
              : <View style={{ height: Math.max(8, (score / 10) * BAR), borderRadius: 12, backgroundColor: score === best ? colors.primary : `${colors.primary}88` }} />}
          </View>
          <Text style={{ ...TYPOGRAPHY.caption, textAlign: 'center', color: colors.textSecondary, marginTop: 6 }}>S{n}</Text>
        </PressScale>
      </Animated.View>
    );
  });

  return (
    <View style={{ marginTop: SPACING.base, paddingTop: SPACING.base, borderTopWidth: 1, borderTopColor: colors.border }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', marginBottom: SPACING.md }}>
        <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.text, flex: 1 }}>Your season journey</Text>
        <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.textSecondary }}>
          {remaining.length === 1 ? '1 season to go' : `${remaining.length} seasons to go`}
        </Text>
      </View>
      {scroll
        ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>{columns}</ScrollView>
        : <View style={{ flexDirection: 'row', gap: 8 }}>{columns}</View>}
      <PressScale
        onPress={onPress}
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: SPACING.md, height: 48, borderRadius: 24, backgroundColor: colors.primary }}
      >
        <Play size={15} color={colors.bg} fill={colors.bg} />
        <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.bg }}>Rate Season {next}</Text>
      </PressScale>
    </View>
  );
}
