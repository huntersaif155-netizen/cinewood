import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, RefreshControl, ActivityIndicator, Pressable, Alert } from 'react-native';
import { BookOpen, PenLine, RefreshCw, Trash2, Users2, Layers, Wrench } from 'lucide-react-native';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import {
  getUsageTotals, getUsageTimeWindows, getTopUsers, getCollectionBreakdown,
} from '../services/usageLogger';
import { backfillRatingStats } from '../services/db';

function opTotal(o) {
  return (o?.reads || 0) + (o?.writes || 0) + (o?.updates || 0) + (o?.deletes || 0);
}

function StatCard({ Icon, label, value, color, colors }) {
  return (
    <View
      className="flex-1 rounded-2xl border p-4"
      style={{ backgroundColor: colors.surface, borderColor: colors.surface, minWidth: '47%' }}
    >
      <View className="flex-row items-center justify-between">
        <View className="items-center justify-center rounded-xl" style={{ width: 32, height: 32, backgroundColor: `${color}18` }}>
          <Icon size={16} color={color} />
        </View>
      </View>
      <Text style={{ fontFamily: 'Fredoka-SemiBold', fontSize: 22, color: colors.text, marginTop: 10 }}>
        {value.toLocaleString()}
      </Text>
      <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.textSecondary, marginTop: 2 }}>{label}</Text>
    </View>
  );
}

function WindowRow({ label, stats, colors }) {
  return (
    <View className="flex-row items-center justify-between py-2.5">
      <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.text }}>{label}</Text>
      <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>
        {opTotal(stats).toLocaleString()} ops
      </Text>
    </View>
  );
}

function BreakdownBar({ label, value, max, color, colors }) {
  const pct = max > 0 ? Math.max(4, Math.round((value / max) * 100)) : 0;
  return (
    <View style={{ marginTop: 12 }}>
      <View className="flex-row items-center justify-between mb-1.5">
        <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.text }} numberOfLines={1}>
          {label}
        </Text>
        <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>{value.toLocaleString()}</Text>
      </View>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.border, overflow: 'hidden' }}>
        <View style={{ width: `${pct}%`, height: '100%', borderRadius: 4, backgroundColor: color }} />
      </View>
    </View>
  );
}

export default function FirestoreUsageScreen() {
  const colors = useThemeColors();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [totals, setTotals] = useState({ reads: 0, writes: 0, updates: 0, deletes: 0 });
  const [windows, setWindows] = useState({ today: {}, week: {}, month: {} });
  const [topUsers, setTopUsers] = useState([]);
  const [collections, setCollections] = useState([]);
  const [backfilling, setBackfilling] = useState(false);
  const [backfillProgress, setBackfillProgress] = useState(null);

  const load = useCallback(async () => {
    const [t, w, u, c] = await Promise.all([
      getUsageTotals(),
      getUsageTimeWindows(),
      getTopUsers(8),
      getCollectionBreakdown(),
    ]);
    setTotals(t);
    setWindows(w);
    setTopUsers(u);
    setCollections(c);
  }, []);

  useEffect(() => {
    load().finally(() => setLoading(false));
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const runBackfill = () => {
    Alert.alert(
      'Backfill rating stats',
      'One-time migration for ratings that existed before rating counts were denormalized onto content docs. Reads every title\'s ratings subcollection once (this is the expensive scan the rest of the app was rewritten to avoid, fine as a single manual run). Continue?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Run backfill',
          onPress: async () => {
            setBackfilling(true);
            setBackfillProgress({ done: 0, total: 0 });
            try {
              const result = await backfillRatingStats((done, total) => setBackfillProgress({ done, total }));
              Alert.alert('Backfill complete', `Scanned ${result.scanned} titles, updated ${result.updated}.`);
              await load();
            } catch (err) {
              Alert.alert('Backfill failed', err.message);
            } finally {
              setBackfilling(false);
              setBackfillProgress(null);
            }
          },
        },
      ]
    );
  };

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center" style={{ backgroundColor: colors.bg }}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  const maxCollectionTotal = Math.max(1, ...collections.map(opTotal));
  const maxUserTotal = Math.max(1, ...topUsers.map((u) => u.total || 0));

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
    >
      <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text }}>Firestore Usage</Text>
      <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 2, marginBottom: 16 }}>
        All-time totals, live since logging was enabled.
      </Text>

      <View className="flex-row flex-wrap gap-3">
        <StatCard Icon={BookOpen} label="Total reads" value={totals.reads} color={colors.tertiary} colors={colors} />
        <StatCard Icon={PenLine} label="Total writes" value={totals.writes} color={colors.primary} colors={colors} />
        <StatCard Icon={RefreshCw} label="Total updates" value={totals.updates} color={colors.secondary} colors={colors} />
        <StatCard Icon={Trash2} label="Total deletes" value={totals.deletes} color={colors.lost} colors={colors} />
      </View>

      <Pressable
        onPress={runBackfill}
        disabled={backfilling}
        className="flex-row items-center justify-center gap-2 rounded-2xl border p-3.5 mt-5"
        style={{ backgroundColor: colors.surface, borderColor: colors.surface, opacity: backfilling ? 0.6 : 1 }}
      >
        {backfilling ? <ActivityIndicator size="small" color={colors.primary} /> : <Wrench size={16} color={colors.primary} />}
        <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.primary }}>
          {backfilling
            ? `Backfilling rating stats… ${backfillProgress?.done || 0}/${backfillProgress?.total || 0}`
            : 'Backfill rating stats (one-time)'}
        </Text>
      </Pressable>

      <View className="rounded-2xl border p-4 mt-5" style={{ backgroundColor: colors.surface, borderColor: colors.surface }}>
        <Text style={{ ...TYPOGRAPHY.bodySmallBold, color: colors.text, marginBottom: 4 }}>Activity over time</Text>
        <WindowRow label="Today" stats={windows.today} colors={colors} />
        <View style={{ height: 1, backgroundColor: colors.border }} />
        <WindowRow label="This week" stats={windows.week} colors={colors} />
        <View style={{ height: 1, backgroundColor: colors.border }} />
        <WindowRow label="This month" stats={windows.month} colors={colors} />
      </View>

      <View className="flex-row items-center gap-2 mt-6 mb-2">
        <Users2 size={16} color={colors.text} />
        <Text style={{ ...TYPOGRAPHY.bodySmallBold, color: colors.text }}>Most active users</Text>
      </View>
      <View className="rounded-2xl border p-4" style={{ backgroundColor: colors.surface, borderColor: colors.surface }}>
        {topUsers.length === 0 ? (
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>No activity logged yet.</Text>
        ) : (
          topUsers.map((u, i) => (
            <BreakdownBar
              key={u.uid || i}
              label={u.email || u.uid}
              value={u.total || 0}
              max={maxUserTotal}
              color={colors.primary}
              colors={colors}
            />
          ))
        )}
      </View>

      <View className="flex-row items-center gap-2 mt-6 mb-2">
        <Layers size={16} color={colors.text} />
        <Text style={{ ...TYPOGRAPHY.bodySmallBold, color: colors.text }}>Usage by collection</Text>
      </View>
      <View className="rounded-2xl border p-4" style={{ backgroundColor: colors.surface, borderColor: colors.surface }}>
        {collections.length === 0 ? (
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>No activity logged yet.</Text>
        ) : (
          collections.map((c, i) => (
            <BreakdownBar
              key={c.collection || i}
              label={c.collection}
              value={opTotal(c)}
              max={maxCollectionTotal}
              color={colors.tertiary}
              colors={colors}
            />
          ))
        )}
      </View>
    </ScrollView>
  );
}
