import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, FlatList, RefreshControl, ActivityIndicator, TouchableOpacity, TextInput, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Swords, Scale, Search } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { SPACING, TYPOGRAPHY, RADIUS } from '../theme/tokens';
import { FilterChipRow, FilterGroup } from '../components/FilterChipRow';
import CollapsibleFilters from '../components/CollapsibleFilters';
import DuelCandidateCard from '../components/DuelCandidateCard';
import DuelCard from '../components/DuelCard';
import FloatingIcon from '../components/FloatingIcon';
import { getOpenDuelCandidates, listDuels, getDuel } from '../services/duelsApi';
import { getUserProfile } from '../services/db';
import { auth } from '../services/firebase';

const STATUS_FILTERS = [
  { value: undefined, label: 'All' },
  { value: 'ongoing', label: 'Ongoing' },
  { value: 'in_jury', label: 'In Jury' },
  { value: 'finished', label: 'Finished' },
];
const RESULT_FILTERS = [
  { value: undefined, label: 'Any result' },
  { value: 'draw', label: 'Draws' },
  { value: 'insufficient_votes', label: 'Insufficient votes' },
];
const SORT_OPTIONS = [
  { value: 'recent', label: 'Recent' },
  { value: 'most_liked', label: 'Most Liked' },
  { value: 'most_discussed', label: 'Most Discussed' },
  { value: 'most_judge_votes', label: 'Most Judge Votes' },
  { value: 'closest_contest', label: 'Closest Contest' },
  { value: 'biggest_gap', label: 'Biggest Gap' },
];

export default function ArenaScreen({ navigation }) {
  const colors = useThemeColors();

  const [candidates, setCandidates] = useState([]);
  // Loads silently in the background — no spinner on entry. The only
  // loading indicator left is the native pull-to-refresh one (see
  // `refreshing` below), shown only when the user explicitly drags to
  // refresh, which is when a fresh call actually goes out.
  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [friendNames, setFriendNames] = useState({}); // uid -> profile, for candidate cards + feed names
  const [idSearch, setIdSearch] = useState('');
  const [idSearchBusy, setIdSearchBusy] = useState(false);

  const [status, setStatus] = useState(undefined);
  const [result, setResult] = useState(undefined);
  const [sort, setSort] = useState('recent');
  const [duels, setDuels] = useState([]);
  const [duelsLoading, setDuelsLoading] = useState(false); // see candidatesLoading note above
  const [refreshing, setRefreshing] = useState(false);

  // Resolves any uids not already cached in `friendNames` and merges them in.
  // Reads the latest cache via the setState functional-update form instead of
  // closing over the `friendNames` variable, so this is safe to call from
  // callbacks that don't have `friendNames` in their own dependency array.
  const resolveNames = useCallback((uids) => {
    setFriendNames((prev) => {
      const missing = uids.filter((uid) => !prev[uid]);
      if (missing.length) {
        Promise.all(missing.map((uid) => getUserProfile(uid).catch(() => null))).then((profiles) => {
          setFriendNames((current) => {
            const next = { ...current };
            profiles.forEach((p, i) => { if (p) next[missing[i]] = p; });
            return next;
          });
        });
      }
      return prev; // this call itself doesn't change state — the async follow-up above does
    });
  }, []);

  const loadCandidates = useCallback(async () => {
    try {
      const list = await getOpenDuelCandidates();
      setCandidates(list);
      const uids = new Set();
      list.forEach((c) => { uids.add(c.userA.uid); uids.add(c.userB.uid); });
      resolveNames([...uids]);
    } catch {
      setCandidates([]);
    } finally {
      setCandidatesLoading(false);
    }
  }, [resolveNames]);

  const loadDuels = useCallback(async () => {
    try {
      const list = await listDuels({ status, result, sort, limit: 30 });
      setDuels(list);
      const uids = new Set();
      list.forEach((d) => (d.contestants || []).forEach((uid) => uids.add(uid)));
      resolveNames([...uids]);
    } catch {
      setDuels([]);
    } finally {
      setDuelsLoading(false);
    }
  }, [status, result, sort, resolveNames]);

  useFocusEffect(useCallback(() => { loadCandidates(); }, [loadCandidates]));
  useEffect(() => { loadDuels(); }, [loadDuels]);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([loadCandidates(), loadDuels()]);
    setRefreshing(false);
  };

  const namesByUid = Object.fromEntries(Object.entries(friendNames).map(([uid, p]) => [uid, p?.name]));

  const handleIdSearch = async () => {
    const id = idSearch.trim();
    if (!id || idSearchBusy) return;
    Haptics.selectionAsync();
    setIdSearchBusy(true);
    try {
      await getDuel(id); // throws if no such duel exists
      setIdSearch('');
      navigation.navigate('DuelDetail', { duelId: id });
    } catch (err) {
      Alert.alert("Couldn't find that duel", "Double-check the ID and try again.");
    } finally {
      setIdSearchBusy(false);
    }
  };

  const labelFor = (options, value) => options.find((o) => o.value === value)?.label;
  const filterSummary = [labelFor(STATUS_FILTERS, status), labelFor(RESULT_FILTERS, result), labelFor(SORT_OPTIONS, sort)]
    .filter(Boolean).join(' · ');

  const ListHeader = (
    <View style={{ marginBottom: SPACING.base }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginBottom: SPACING.lg, backgroundColor: colors.surface, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: colors.border, paddingHorizontal: SPACING.base, paddingVertical: 4 }}>
        <Search size={15} color={colors.textSecondary} />
        <TextInput
          value={idSearch}
          onChangeText={setIdSearch}
          onSubmitEditing={handleIdSearch}
          placeholder="Find a duel by ID"
          placeholderTextColor={colors.textSecondary}
          autoCapitalize="none"
          returnKeyType="search"
          style={{ flex: 1, ...TYPOGRAPHY.bodySmall, color: colors.text, paddingVertical: 8 }}
        />
        {idSearch.trim() ? (
          <TouchableOpacity onPress={handleIdSearch} disabled={idSearchBusy}>
            {idSearchBusy ? <ActivityIndicator size="small" color={colors.primary} /> : <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.primary }}>Go</Text>}
          </TouchableOpacity>
        ) : null}
      </View>

      {candidates.length > 0 ? (
        <View style={{ marginBottom: SPACING.lg }}>
          <Text style={{ ...TYPOGRAPHY.headingXS, color: colors.text, marginBottom: SPACING.sm }}>Open Challenges</Text>
          {candidates.map((c, i) => {
            const myUid = auth.currentUser?.uid;
            const theirUid = c.userA.uid === myUid ? c.userB.uid : c.userA.uid;
            return (
              <View key={c.id} style={{ marginBottom: SPACING.sm }}>
                <DuelCandidateCard
                  candidate={c}
                  index={i}
                  friendProfile={friendNames[theirUid]}
                  onStarted={(duelId) => navigation.navigate('DuelDetail', { duelId })}
                  onIgnored={(id) => setCandidates((prev) => prev.filter((x) => x.id !== id))}
                  onChallenged={(id, byUid) => setCandidates((prev) => prev.map((x) => (x.id === id ? { ...x, status: 'challenged', challengedBy: byUid } : x)))}
                />
              </View>
            );
          })}
        </View>
      ) : null}

      <View className="flex-row items-center justify-between" style={{ marginBottom: SPACING.sm }}>
        <Text style={{ ...TYPOGRAPHY.headingXS, color: colors.text }}>Arena</Text>
        <TouchableOpacity
          onPress={() => navigation.navigate('JudgeDirectory')}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }}
        >
          {/* Scale (scales of justice), not Users — a people icon read as
              "friends," not "judges." Gavel is used elsewhere (inviting a
              judge to a specific Duel) so this stays visually distinct:
              Scale = browse the directory, Gavel = act on one Duel. */}
          <Scale size={16} color={colors.primary} />
        </TouchableOpacity>
      </View>

      <CollapsibleFilters summary={filterSummary}>
        <FilterGroup label="Status">
          <FilterChipRow options={STATUS_FILTERS} selected={status} onChange={setStatus} />
        </FilterGroup>
        <FilterGroup label="Result">
          <FilterChipRow options={RESULT_FILTERS} selected={result} onChange={setResult} />
        </FilterGroup>
        <FilterGroup label="Sort">
          <FilterChipRow options={SORT_OPTIONS} selected={sort} onChange={setSort} />
        </FilterGroup>
      </CollapsibleFilters>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <FlatList
        data={duels}
        keyExtractor={(d) => d.id}
        contentContainerStyle={{ padding: SPACING.base }}
        ListHeaderComponent={ListHeader}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        renderItem={({ item, index }) => (
          <DuelCard duel={item} namesByUid={namesByUid} index={index} onPress={(d) => navigation.navigate('DuelDetail', { duelId: d.id })} />
        )}
        ListEmptyComponent={
          <View style={{ alignItems: 'center', marginTop: SPACING.xl, paddingHorizontal: SPACING.lg }}>
            <FloatingIcon><Swords size={32} color={colors.textSecondary} /></FloatingIcon>
            <Text style={{ ...TYPOGRAPHY.body, color: colors.textSecondary, marginTop: SPACING.sm, textAlign: 'center' }}>
              No Duels match these filters yet.
            </Text>
          </View>
        }
      />
    </View>
  );
}
