import React, { useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, Alert } from 'react-native';
import Animated, { FadeInDown, Easing } from 'react-native-reanimated';
import { Image } from 'expo-image';
import { Star, Swords, X } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { SPACING, RADIUS, TYPOGRAPHY, shadow } from '../theme/tokens';
import { auth } from '../services/firebase';
import { startDuel, ignoreDuelCandidate, challengeDuelCandidate } from '../services/duelsApi';

// One open candidate from GET /v1/duels/candidates. `candidate.userA`/`userB`
// are the sorted-uid pair the Worker stores (design §2) — this component
// doesn't care which is "me", it just finds whichever side matches the
// signed-in uid for display order (me first, friend second).
export default function DuelCandidateCard({ candidate, friendProfile, onStarted, onIgnored, onChallenged, index = 0 }) {
  const colors = useThemeColors();
  const [busy, setBusy] = useState(false);
  const myUid = auth.currentUser?.uid;

  const mine = candidate.userA.uid === myUid ? candidate.userA : candidate.userB;
  const theirs = candidate.userA.uid === myUid ? candidate.userB : candidate.userA;

  // Three states: plain suggestion ('candidate'), a challenge I sent that's
  // awaiting them, or a challenge they sent that's awaiting me.
  const iChallenged = candidate.status === 'challenged' && candidate.challengedBy === myUid;
  const theyChallenged = candidate.status === 'challenged' && candidate.challengedBy !== myUid;

  const handleChallenge = async () => {
    if (busy) return;
    setBusy(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await challengeDuelCandidate(candidate.id);
      onChallenged?.(candidate.id, myUid);
    } catch (err) {
      Alert.alert("Couldn't send challenge", err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleAccept = async () => {
    if (busy) return;
    setBusy(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      const duelId = await startDuel(candidate.id);
      onStarted?.(duelId, candidate);
    } catch (err) {
      Alert.alert("Couldn't start Duel", err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleIgnore = async () => {
    if (busy) return;
    setBusy(true);
    Haptics.selectionAsync();
    try {
      await ignoreDuelCandidate(candidate.id);
      onIgnored?.(candidate.id);
    } catch (err) {
      Alert.alert("Couldn't dismiss this", err.message);
      setBusy(false);
    }
  };

  return (
    <Animated.View
      entering={FadeInDown.delay(Math.min(index * 45, 360)).duration(260).easing(Easing.out(Easing.cubic))}
      style={[{ backgroundColor: colors.surface, borderRadius: RADIUS.card, padding: SPACING.base, flexDirection: 'row', gap: SPACING.md }, shadow(colors, 'subtle')]}
    >
      {candidate.posterUrl ? (
        <Image source={{ uri: candidate.posterUrl }} style={{ width: 56, height: 84, borderRadius: RADIUS.sm }} contentFit="cover" cachePolicy="memory-disk" />
      ) : (
        <View style={{ width: 56, height: 84, borderRadius: RADIUS.sm, backgroundColor: colors.border }} />
      )}

      <View style={{ flex: 1 }}>
        <Text style={{ ...TYPOGRAPHY.titleSmall, color: colors.text }} numberOfLines={1}>{candidate.contentName}</Text>

        <View className="flex-row items-center" style={{ marginTop: 6, gap: SPACING.md }}>
          <View className="flex-row items-center" style={{ gap: 3 }}>
            <Star size={13} color={colors.secondary} fill={colors.secondary} />
            <Text style={{ ...TYPOGRAPHY.bodySmallBold, color: colors.text }}>{mine.stars}</Text>
            <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>you</Text>
          </View>
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>vs</Text>
          <View className="flex-row items-center" style={{ gap: 3 }}>
            <Star size={13} color={colors.secondary} fill={colors.secondary} />
            <Text style={{ ...TYPOGRAPHY.bodySmallBold, color: colors.text }}>{theirs.stars}</Text>
            <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }} numberOfLines={1}>{friendProfile?.name || 'friend'}</Text>
          </View>
        </View>

        <Text style={{ ...TYPOGRAPHY.caption, color: colors.lost, marginTop: 2 }}>
          {iChallenged
            ? `Waiting on ${friendProfile?.name || 'them'} to accept`
            : theyChallenged
              ? `${friendProfile?.name || 'They'} challenged you to a Duel`
              : `${candidate.diff.toFixed(1)} pts apart — pick a side`}
        </Text>

        <View className="flex-row" style={{ gap: SPACING.sm, marginTop: SPACING.sm }}>
          {iChallenged ? (
            <View style={{ flex: 1, borderRadius: RADIUS.pill, paddingVertical: 8, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 4, borderWidth: 1, borderColor: colors.border }}>
              <Text style={{ ...TYPOGRAPHY.button, color: colors.textSecondary }}>Challenge sent</Text>
            </View>
          ) : (
            <TouchableOpacity
              onPress={theyChallenged ? handleAccept : handleChallenge}
              disabled={busy}
              activeOpacity={0.85}
              style={{ flex: 1, backgroundColor: colors.primary, borderRadius: RADIUS.pill, paddingVertical: 8, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 4, opacity: busy ? 0.6 : 1 }}
            >
              {busy ? <ActivityIndicator size="small" color="#fff" /> : (
                <>
                  <Swords size={14} color="#fff" />
                  <Text style={{ ...TYPOGRAPHY.button, color: '#fff' }}>{theyChallenged ? 'Accept Duel' : 'Challenge'}</Text>
                </>
              )}
            </TouchableOpacity>
          )}
          <TouchableOpacity
            onPress={handleIgnore}
            disabled={busy}
            activeOpacity={0.85}
            style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, opacity: busy ? 0.6 : 1 }}
          >
            <X size={16} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>
      </View>
    </Animated.View>
  );
}
