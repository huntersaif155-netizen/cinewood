import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, FlatList, ActivityIndicator, Alert, RefreshControl } from 'react-native';
import { Image } from 'expo-image';
import { Gavel, ChevronRight, Trophy } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { SPACING, RADIUS, TYPOGRAPHY, shadow } from '../theme/tokens';
import { FilterChipRow, FilterGroup } from '../components/FilterChipRow';
import CollapsibleFilters from '../components/CollapsibleFilters';
import AnimatedCard from '../components/AnimatedCard';
import FloatingIcon from '../components/FloatingIcon';
import { listJudges, inviteJudge } from '../services/duelsApi';
import { getUserProfile } from '../services/db';
import InfoButton from '../components/InfoButton';

const SORT_OPTIONS = [
  { value: 'wins', label: 'Most Wins' },
  { value: 'titles', label: 'Most Titles Rated' },
  { value: 'recent', label: 'Recently Active' },
];
const SHOW_OPTIONS = [{ value: undefined, label: 'All judges' }, { value: 'true', label: 'Judges of the Arena' }];

// Two modes, same screen:
//   - Browsing: navigated from Profile, tapping a judge opens their profile.
//   - Inviting: navigated from DuelDetailScreen with { inviteForDuelId },
//     tapping a judge invites them to that duel instead.
export default function JudgeDirectoryScreen({ route, navigation }) {
  const colors = useThemeColors();
  const inviteForDuelId = route.params?.inviteForDuelId || null;

  const [arenaOnly, setArenaOnly] = useState(inviteForDuelId ? 'true' : undefined);
  const [sort, setSort] = useState('wins');
  const [judges, setJudges] = useState([]);
  const [names, setNames] = useState({});
  // No spinner on entry, same as Arena/My Duels — loads silently in the
  // background; `refreshing` only flips true (and only then shows the
  // native pull-to-refresh spinner) when the user explicitly drags down.
  const [refreshing, setRefreshing] = useState(false);
  const [invitingUid, setInvitingUid] = useState(null);

  const load = useCallback(async () => {
    try {
      const list = await listJudges({ arenaOnly, sort, limit: 50 });
      setJudges(list);
      const profiles = await Promise.all(list.map((j) => getUserProfile(j.id).catch(() => null)));
      setNames((prev) => {
        const next = { ...prev };
        profiles.forEach((p, i) => { if (p) next[list[i].id] = p; });
        return next;
      });
    } catch {
      setJudges([]);
    }
  }, [arenaOnly, sort]);

  useEffect(() => { load(); }, [load]);

  const handlePullRefresh = async () => {
    setRefreshing(true);
    try { await load(); } finally { setRefreshing(false); }
  };

  const handlePress = async (judge) => {
    if (!inviteForDuelId) {
      navigation.navigate('JudgeProfile', { uid: judge.id });
      return;
    }
    if (invitingUid) return;
    setInvitingUid(judge.id);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      const res = await inviteJudge(inviteForDuelId, judge.id);
      Alert.alert(res.alreadyInvited ? 'Already invited' : 'Invited!', res.alreadyInvited ? `${names[judge.id]?.name || 'This judge'} was already invited to this Duel.` : `${names[judge.id]?.name || 'They'} will get a heads-up.`);
      if (!res.alreadyInvited) navigation.goBack();
    } catch (err) {
      Alert.alert("Couldn't send the invite", err.message);
    } finally {
      setInvitingUid(null);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ padding: SPACING.base, paddingBottom: 0 }}>
        {inviteForDuelId ? (
          <View className="flex-row items-center" style={{ gap: 5, marginBottom: SPACING.base }}>
            <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.primary }}>Invite a judge</Text>
            <InfoButton
              title="Inviting a judge"
              message="Tap anyone below to invite them to weigh in on your Duel. It sends a heads-up — it doesn't guarantee they'll vote."
            />
          </View>
        ) : null}
        <CollapsibleFilters
          summary={[SHOW_OPTIONS.find((o) => o.value === arenaOnly)?.label, SORT_OPTIONS.find((o) => o.value === sort)?.label].filter(Boolean).join(' · ')}
        >
          <FilterGroup label="Show">
            <FilterChipRow options={SHOW_OPTIONS} selected={arenaOnly} onChange={setArenaOnly} />
          </FilterGroup>
          <FilterGroup label="Sort">
            <FilterChipRow options={SORT_OPTIONS} selected={sort} onChange={setSort} />
          </FilterGroup>
        </CollapsibleFilters>
      </View>

      <FlatList
        data={judges}
        keyExtractor={(j) => j.id}
        contentContainerStyle={{ padding: SPACING.base }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handlePullRefresh} tintColor={colors.primary} />}
        ListEmptyComponent={
          <View style={{ alignItems: 'center', marginTop: SPACING.xl, paddingHorizontal: SPACING.lg }}>
            <FloatingIcon><Gavel size={32} color={colors.textSecondary} /></FloatingIcon>
            <Text style={{ ...TYPOGRAPHY.body, color: colors.textSecondary, marginTop: SPACING.sm, textAlign: 'center' }}>
              No judges match this filter yet.
            </Text>
          </View>
        }
        renderItem={({ item, index }) => {
          const profile = names[item.id];
          const busy = invitingUid === item.id;
          return (
            <AnimatedCard
              index={index}
              disabled={busy}
              onPress={() => handlePress(item)}
              accessibilityLabel={`Open ${profile?.name || 'judge'}'s profile`}
              style={[{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: RADIUS.card, padding: SPACING.base, marginBottom: SPACING.sm, opacity: busy ? 0.6 : 1 }, shadow(colors, 'subtle')]}
            >
              {profile?.photoURL ? (
                <Image source={{ uri: profile.photoURL }} style={{ width: 40, height: 40, borderRadius: 20, marginRight: SPACING.md }} />
              ) : (
                <View style={{ width: 40, height: 40, borderRadius: 20, marginRight: SPACING.md, backgroundColor: colors.border, alignItems: 'center', justifyContent: 'center' }}>
                  <Gavel size={16} color={colors.textSecondary} />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <View className="flex-row items-center" style={{ gap: 4 }}>
                  <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.text }} numberOfLines={1}>{profile?.name || 'Judge'}</Text>
                  {item.isJudgeOfTheArena ? <Trophy size={13} color={colors.secondary} /> : null}
                </View>
                <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 1 }}>
                  {item.verifiedWins || 0} wins · {item.titlesRatedCount || 0} titles rated
                </Text>
              </View>
              {busy ? <ActivityIndicator size="small" color={colors.primary} /> : <ChevronRight size={16} color={colors.textSecondary} />}
            </AnimatedCard>
          );
        }}
      />
    </View>
  );
}
