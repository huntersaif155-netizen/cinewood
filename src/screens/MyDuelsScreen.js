import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, FlatList, RefreshControl } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Trophy, Zap, Swords } from 'lucide-react-native';
import { useThemeColors } from '../theme/palette';
import { SPACING, RADIUS, TYPOGRAPHY, shadow } from '../theme/tokens';
import DuelCard from '../components/DuelCard';
import FloatingIcon from '../components/FloatingIcon';
import { listDuels } from '../services/duelsApi';
import { getUserProfile } from '../services/db';
import { auth } from '../services/firebase';

export default function MyDuelsScreen({ navigation }) {
  const colors = useThemeColors();
  const myUid = auth.currentUser?.uid;

  const [duelStats, setDuelStats] = useState(null); // { wins, xpFromDuels } — synced by the Worker's cron (Phase 2)
  const [duels, setDuels] = useState([]);
  const [names, setNames] = useState({});
  // No spinner on entry — loads silently in the background. `refreshing`
  // only flips true when the user explicitly pulls to refresh, which is
  // the only time a loading indicator shows and the only "manual" trigger
  // for a fresh call to the database (see handlePullRefresh below).
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const [profile, list] = await Promise.all([
      getUserProfile(myUid).catch(() => null),
      listDuels({ contestantUid: myUid, sort: 'recent', limit: 50 }),
    ]);
    setDuelStats(profile?.duelStats || { wins: 0, xpFromDuels: 0 });
    setDuels(list);
    const uids = new Set();
    list.forEach((d) => (d.contestants || []).forEach((uid) => uids.add(uid)));
    const profiles = await Promise.all([...uids].map((uid) => getUserProfile(uid).catch(() => null)));
    const next = {};
    [...uids].forEach((uid, i) => { if (profiles[i]) next[uid] = profiles[i].name; });
    setNames(next);
  }, [myUid]);

  useFocusEffect(useCallback(() => { load().catch(() => {}); }, [load]));

  const handlePullRefresh = async () => {
    setRefreshing(true);
    try { await load(); } catch {} finally { setRefreshing(false); }
  };

  const finished = duels.filter((d) => d.status === 'finished');
  const losses = finished.filter((d) => d.result === 'win' && d.winnerUid && d.winnerUid !== myUid).length;
  const draws = finished.filter((d) => d.result === 'draw').length;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <FlatList
        data={duels}
        keyExtractor={(d) => d.id}
        contentContainerStyle={{ padding: SPACING.base }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handlePullRefresh} tintColor={colors.primary} />}
        ListHeaderComponent={
          <View style={[{ flexDirection: 'row', backgroundColor: colors.surface, borderRadius: RADIUS.card, padding: SPACING.base, marginBottom: SPACING.lg }, shadow(colors, 'subtle')]}>
            <Stat icon={<Trophy size={16} color={colors.success} />} value={duelStats?.wins || 0} label="Wins" colors={colors} />
            <Stat value={losses} label="Losses" colors={colors} />
            <Stat value={draws} label="Draws" colors={colors} />
            <Stat icon={<Zap size={16} color={colors.secondary} />} value={duelStats?.xpFromDuels || 0} label="XP earned" colors={colors} />
          </View>
        }
        ListEmptyComponent={
          <View style={{ alignItems: 'center', marginTop: SPACING.xl, paddingHorizontal: SPACING.lg }}>
            <FloatingIcon><Swords size={32} color={colors.textSecondary} /></FloatingIcon>
            <Text style={{ ...TYPOGRAPHY.body, color: colors.textSecondary, marginTop: SPACING.sm, textAlign: 'center' }}>
              No Duels yet — rate something a friend disagreed with to start one.
            </Text>
          </View>
        }
        renderItem={({ item, index }) => (
          <DuelCard
            duel={item}
            namesByUid={names}
            index={index}
            // MyDuelsScreen lives in ProfileStack; DuelDetail is registered
            // in HomeStack (see RootNavigator.js) — cross-stack navigation
            // needs the nested { screen, params } form, same pattern
            // ProfileScreen already uses to reach ContentDetail.
            onPress={(d) => navigation.navigate('Home', { screen: 'DuelDetail', params: { duelId: d.id } })}
          />
        )}
      />
    </View>
  );
}

function Stat({ icon, value, label, colors }) {
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      {icon}
      <Text style={{ ...TYPOGRAPHY.titleSmall, color: colors.text, marginTop: icon ? 4 : 0 }}>{value}</Text>
      <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }} numberOfLines={1}>{label}</Text>
    </View>
  );
}
