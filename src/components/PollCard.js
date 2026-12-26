import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Check, BarChart3 } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { RADIUS, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { voteOnPoll } from '../services/db';

export default function PollCard({ message, chatId, currentUser, colors, isMine }) {
  const [voting, setVoting] = useState(false);
  const votes = message.votes || {};
  const options = message.options || [];
  const totalVotes = Object.keys(votes).length;
  const myVote = votes[currentUser.uid];

  const handleVote = async (optionId) => {
    if (voting) return;
    setVoting(true);
    Haptics.selectionAsync();
    try {
      await voteOnPoll(chatId, message.id, currentUser.uid, optionId);
    } catch (err) {
      // Silent — vote just doesn't register; the tap itself is low-stakes.
    } finally {
      setVoting(false);
    }
  };

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: isMine ? colors.primary : colors.surface, borderColor: isMine ? colors.primary : colors.border },
      ]}
    >
      <View style={styles.header}>
        <BarChart3 size={15} color={isMine ? '#fff' : colors.primary} />
        <Text style={[styles.question, { color: isMine ? '#fff' : colors.text }]}>{message.question}</Text>
      </View>

      {options.map((opt) => {
        const count = Object.values(votes).filter((v) => v === opt.id).length;
        const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
        const selected = myVote === opt.id;
        return (
          <PollOptionRow
            key={opt.id}
            option={opt}
            count={count}
            pct={pct}
            selected={selected}
            showResults={myVote != null}
            isMine={isMine}
            colors={colors}
            onPress={() => handleVote(opt.id)}
          />
        );
      })}

      <Text style={[styles.voteCount, { color: isMine ? 'rgba(255,255,255,0.75)' : colors.textSecondary }]}>
        {totalVotes === 0 ? 'No votes yet' : `${totalVotes} vote${totalVotes === 1 ? '' : 's'}`}
      </Text>
    </View>
  );
}

function PollOptionRow({ option, count, pct, selected, showResults, isMine, colors, onPress }) {
  const fillStyle = useAnimatedStyle(() => ({
    width: withTiming(`${showResults ? pct : 0}%`, { duration: 280 }),
  }));

  const fillColor = isMine ? 'rgba(255,255,255,0.28)' : `${colors.primary}26`;
  const borderColor = isMine ? 'rgba(255,255,255,0.5)' : colors.border;

  return (
    <TouchableOpacity
      activeOpacity={0.75}
      onPress={onPress}
      style={[styles.option, { borderColor: selected ? (isMine ? '#fff' : colors.primary) : borderColor }]}
    >
      <Animated.View style={[styles.optionFill, { backgroundColor: fillColor }, fillStyle]} />
      <View style={styles.optionContent}>
        <Text
          numberOfLines={2}
          style={[styles.optionText, { color: isMine ? '#fff' : colors.text, fontFamily: selected ? 'Nunito-Bold' : 'Nunito' }]}
        >
          {option.text}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {showResults && (
            <Text style={[styles.optionPct, { color: isMine ? 'rgba(255,255,255,0.85)' : colors.textSecondary }]}>
              {pct}%
            </Text>
          )}
          {selected && <Check size={14} color={isMine ? '#fff' : colors.primary} />}
        </View>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: RADIUS.lg, borderWidth: 1, padding: SPACING.md, minWidth: 220, maxWidth: 280 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginBottom: SPACING.sm },
  question: { ...TYPOGRAPHY.bodySmallBold, flex: 1 },
  option: {
    borderRadius: RADIUS.md, borderWidth: 1, marginBottom: 6, overflow: 'hidden', position: 'relative',
  },
  optionFill: { position: 'absolute', top: 0, bottom: 0, left: 0, borderRadius: RADIUS.md },
  optionContent: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 10, paddingVertical: 9, gap: 8,
  },
  optionText: { fontSize: 13, flex: 1 },
  optionPct: { ...TYPOGRAPHY.captionBold },
  voteCount: { ...TYPOGRAPHY.micro, marginTop: 2 },
});
