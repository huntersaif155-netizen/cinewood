import React from 'react';
import { View, Text } from 'react-native';
import { Image } from 'expo-image';
import { Heart, MessageCircle, Gavel, Star } from 'lucide-react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useThemeColors } from '../theme/palette';
import { SPACING, RADIUS, TYPOGRAPHY, shadow } from '../theme/tokens';
import AnimatedCard from './AnimatedCard';

const STATUS_LABEL = {
  ongoing: 'Debating',
  in_jury: 'Voting',
  finished: 'Finished',
};

function statusColor(duel, colors) {
  if (duel.status === 'ongoing') return colors.secondary;
  if (duel.status === 'in_jury') return colors.tertiary;
  if (duel.result === 'draw') return colors.textSecondary;
  if (duel.result === 'insufficient_votes') return colors.textSecondary;
  return colors.success;
}

function resultLabel(duel) {
  if (duel.status !== 'finished') return STATUS_LABEL[duel.status] || duel.status;
  if (duel.result === 'draw') return 'Draw';
  if (duel.result === 'insufficient_votes') return 'Not enough votes';
  return 'Winner decided';
}

// A row in the Arena feed, one GET /v1/duels entry. Vote/like/message
// counts come straight off the duel doc's maintained counters (design §6),
// never computed here.
export default function DuelCard({ duel, namesByUid, onPress, index = 0, staggerEntrance = true }) {
  const colors = useThemeColors();
  const [uidA, uidB] = duel.contestants;
  const nameA = namesByUid?.[uidA] || 'Someone';
  const nameB = namesByUid?.[uidB] || 'Someone';
  const judgeTotal = (duel.judgeVoteCountA || 0) + (duel.judgeVoteCountB || 0);
  const communityTotal = (duel.communityVoteCountA || 0) + (duel.communityVoteCountB || 0);
  const voteTotal = duel.votingMode === 'official_judge' ? judgeTotal : communityTotal;

  return (
    <AnimatedCard
      index={index}
      staggerEntrance={staggerEntrance}
      onPress={() => onPress?.(duel)}
      accessibilityLabel={`Open Duel: ${duel.contentName}`}
      style={[{ backgroundColor: colors.surface, borderRadius: RADIUS.card, padding: SPACING.base, flexDirection: 'row', gap: SPACING.md, marginBottom: SPACING.sm }, null]}
    >
      {duel.posterUrl ? (
        <Image source={{ uri: duel.posterUrl }} style={{ width: 52, height: 78, borderRadius: RADIUS.sm }} contentFit="cover" cachePolicy="memory-disk" />
      ) : (
        <View style={{ width: 52, height: 78, borderRadius: RADIUS.sm, backgroundColor: colors.border }} />
      )}

      <View style={{ flex: 1 }}>
        <View className="flex-row items-center justify-between">
          <Text style={{ ...TYPOGRAPHY.titleSmall, color: colors.text, flex: 1 }} numberOfLines={1}>{duel.contentName}</Text>
          {/* Keyed on status+result so a crossfade plays whenever a card's
              state actually changes (e.g. a pull-to-refresh catches a duel
              moving from "Voting" to "Finished"), React treats the key
              change as a fresh element, which is what entering/exiting
              need to trigger here, rather than one pill-color snapping. */}
          <Animated.View
            key={`${duel.status}-${duel.result || ''}`}
            entering={FadeIn.duration(220)}
            exiting={FadeOut.duration(150)}
            style={{ backgroundColor: statusColor(duel, colors) + '22', paddingHorizontal: 8, paddingVertical: 2, borderRadius: RADIUS.pill }}
          >
            <Text style={{ ...TYPOGRAPHY.micro, color: statusColor(duel, colors) }}>{resultLabel(duel)}</Text>
          </Animated.View>
        </View>

        <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.textSecondary, marginTop: 3 }} numberOfLines={1}>
          {nameA} ({duel.ratings?.[uidA]}/10) vs {nameB} ({duel.ratings?.[uidB]}/10)
        </Text>

        <View className="flex-row items-center" style={{ flexWrap: 'wrap', columnGap: SPACING.md, rowGap: 4, marginTop: SPACING.sm }}>
          <View className="flex-row items-center" style={{ gap: 3 }}>
            <Heart size={13} color={colors.textSecondary} />
            <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>{duel.likeCount || 0}</Text>
          </View>
          <View className="flex-row items-center" style={{ gap: 3 }}>
            <MessageCircle size={13} color={colors.textSecondary} />
            <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>{duel.messageCount || 0}</Text>
          </View>
          {duel.status !== 'ongoing' ? (
            <View className="flex-row items-center" style={{ gap: 3 }}>
              <Gavel size={13} color={colors.textSecondary} />
              <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>{voteTotal}</Text>
            </View>
          ) : null}
          <View className="flex-row items-center" style={{ gap: 3, marginLeft: 'auto' }}>
            <Star size={12} color={colors.lost} />
            <Text style={{ ...TYPOGRAPHY.caption, color: colors.lost }}>{duel.diff?.toFixed(1)} pt gap</Text>
          </View>
        </View>
      </View>
    </AnimatedCard>
  );
}
