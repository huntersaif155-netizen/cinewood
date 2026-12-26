import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { Swords, ArrowRight } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';

// The card dropped into a chat when someone shares a Duel (see
// sendDuelCardMessage in db.js). Only carries a compact snapshot taken at
// share-time, tapping it opens the real DuelDetailScreen via duelId, which
// pulls the live debate/transcript/voting state, so this never goes stale
// the way the preview text could.
export default function DuelChatCard({ message, navigation }) {
  const colors = useThemeColors();
  const card = message.duelCard || {};

  const handlePress = () => {
    Haptics.selectionAsync();
    navigation.navigate('DuelDetail', { duelId: card.duelId });
  };

  const statusLabel = card.status === 'finished' ? 'Results are in'
    : card.status === 'in_jury' ? 'Open for voting'
    : 'Debate in progress';

  return (
    <TouchableOpacity
      activeOpacity={0.88}
      onPress={handlePress}
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.surface }]}
    >
      {card.posterUrl ? (
        <Image source={{ uri: card.posterUrl }} style={styles.poster} contentFit="cover" cachePolicy="memory-disk" />
      ) : (
        <View style={[styles.poster, { backgroundColor: colors.border, alignItems: 'center', justifyContent: 'center' }]}>
          <Swords size={18} color={colors.textSecondary} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>🥊 {card.contentName || 'Movie Duel'}</Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]} numberOfLines={1}>{card.nameA || 'Them'} vs {card.nameB || 'Them'}</Text>
        <View style={styles.ctaRow}>
          <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.primary }}>{statusLabel}</Text>
          <ArrowRight size={13} color={colors.primary} />
        </View>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    borderRadius: 20, borderWidth: 1, padding: 12, width: 270,
  },
  poster: { width: 44, height: 66, borderRadius: 8 },
  title: { fontFamily: 'Fredoka-SemiBold', fontSize: 14 },
  subtitle: { fontFamily: 'Nunito', fontSize: 12, marginTop: 2 },
  ctaRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 8 },
});
