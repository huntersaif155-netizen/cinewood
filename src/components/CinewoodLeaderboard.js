import { tabSwipeGuardProps } from '../services/tabSwipeLock';
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Trophy } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { SPACING, RADIUS, TYPOGRAPHY, shadow } from '../theme/tokens';
import { auth } from '../services/firebase';
import { LEADERBOARD_CATEGORIES, getFullLeaderboard } from '../services/leaderboard';

function initialOf(name) {
  return (name || '?').trim().charAt(0).toUpperCase() || '?';
}

function Avatar({ uri, name, size, colors, ringColor }) {
  const inner = uri ? (
    <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2 }} contentFit="cover" cachePolicy="memory-disk" />
  ) : (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#fff', fontFamily: 'Nunito-Bold', fontSize: size * 0.4 }}>{initialOf(name)}</Text>
    </View>
  );
  if (!ringColor) return inner;
  return (
    <View style={{ padding: 3, borderRadius: (size + 6) / 2, borderWidth: 2, borderColor: ringColor }}>
      {inner}
    </View>
  );
}

const MEDAL = { 1: '🥇', 2: '🥈', 3: '🥉' };
const PODIUM_HEIGHT = { 1: 96, 2: 72, 3: 56 };
const PODIUM_AVATAR = { 1: 68, 2: 54, 3: 54 };
const PODIUM_ORDER = [2, 1, 3]; // left-to-right visual order, #1 in the middle

function PodiumSlot({ entry, category, colors, isMe }) {
  if (!entry) return <View style={{ flex: 1 }} />;
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <Text style={{ fontSize: entry.rank === 1 ? 26 : 20, marginBottom: 4 }}>{MEDAL[entry.rank]}</Text>
      <Avatar uri={entry.photoURL} name={entry.name} size={PODIUM_AVATAR[entry.rank]} colors={colors} ringColor={isMe ? colors.primary : undefined} />
      <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.text, marginTop: 6, maxWidth: 84 }} numberOfLines={1}>
        {entry.name}
      </Text>
      <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }} numberOfLines={1}>
        {category.formatValue(entry.value)}
      </Text>
      <LinearGradient
        colors={[colors.primary, colors.secondary]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{
          width: '86%', marginTop: 8, borderTopLeftRadius: RADIUS.sm, borderTopRightRadius: RADIUS.sm,
          height: PODIUM_HEIGHT[entry.rank], opacity: entry.rank === 1 ? 1 : 0.75,
        }}
      />
    </View>
  );
}

function CompactRow({ entry, colors, isMe, isLast }) {
  return (
    <View
      className="flex-row items-center"
      style={{
        paddingVertical: SPACING.sm,
        borderBottomWidth: isLast ? 0 : 1,
        borderBottomColor: colors.border,
        backgroundColor: isMe ? `${colors.primary}14` : 'transparent',
        marginHorizontal: isMe ? -SPACING.base : 0,
        paddingHorizontal: isMe ? SPACING.base : 0,
        borderRadius: isMe ? RADIUS.sm : 0,
      }}
    >
      <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.textSecondary, width: 28 }}>#{entry.rank}</Text>
      <Avatar uri={entry.photoURL} name={entry.name} size={32} colors={colors} />
      <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.text, marginLeft: SPACING.sm, flex: 1 }} numberOfLines={1}>
        {entry.name}{isMe ? ' (You)' : ''}
      </Text>
      <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.text }}>{entry.category?.formatValue ? entry.category.formatValue(entry.value) : entry.value}</Text>
    </View>
  );
}

export default function CinewoodLeaderboard({ onSelectUser, previewLimit, onSeeAll }) {
  const colors = useThemeColors();
  const uid = auth.currentUser?.uid;
  const [categoryKey, setCategoryKey] = useState(LEADERBOARD_CATEGORIES[0].key);
  const [loading, setLoading] = useState(true);
  const [entries, setEntries] = useState([]);
  const [myRank, setMyRank] = useState(null);

  const category = LEADERBOARD_CATEGORIES.find((c) => c.key === categoryKey);

  const load = useCallback(async (key) => {
    setLoading(true);
    try {
      const full = await getFullLeaderboard(key);
      const list = full.slice(0, 100);
      setEntries(list);
      setMyRank(full.find((e) => e.uid === uid) || null);
    } catch {
      setEntries([]);
      setMyRank(null);
    } finally {
      setLoading(false);
    }
  }, [uid]);

  useEffect(() => { load(categoryKey); }, [categoryKey, load]);

  const top3 = [1, 2, 3].map((rank) => entries.find((e) => e.rank === rank)).filter(Boolean);
  const restFull = entries.filter((e) => e.rank > 3);
  // On Home, this is one of three equal sections sharing a scroll view,
  // showing all 97 remaining rows there would turn "a quick glance at
  // where I stand" into its own dedicated scroll session. previewLimit
  // caps that case; the full 1–100 list is one tap away via onSeeAll
  // (LeaderboardScreen renders this same component with no limit).
  const rest = previewLimit ? restFull.slice(0, previewLimit) : restFull;
  const iAmInTop100 = !!entries.find((e) => e.uid === uid);

  return (
    <View
      style={[
        { backgroundColor: colors.surface, borderRadius: RADIUS.card, padding: SPACING.base },
        shadow(colors, 'card'),
      ]}
    >
      <View className="flex-row items-center" style={{ gap: 8, marginBottom: SPACING.sm }}>
        <Trophy size={18} color={colors.primary} />
        <Text style={{ ...TYPOGRAPHY.title, color: colors.text }}>Leaderboard</Text>
      </View>

      <ScrollView horizontal {...tabSwipeGuardProps} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: SPACING.sm }}>
        {LEADERBOARD_CATEGORIES.map((c) => {
          const active = c.key === categoryKey;
          return (
            <TouchableOpacity
              key={c.key}
              onPress={() => { Haptics.selectionAsync(); setCategoryKey(c.key); }}
              className="rounded-full border"
              style={{
                paddingVertical: 6, paddingHorizontal: SPACING.md,
                backgroundColor: active ? colors.primary : colors.bg,
                borderColor: active ? colors.primary : colors.border,
              }}
            >
              <Text style={{ ...TYPOGRAPHY.captionBold, color: active ? '#fff' : colors.textSecondary }}>
                {c.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {loading ? (
        <View style={{ paddingVertical: SPACING.xl, alignItems: 'center' }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : entries.length === 0 ? (
        <View style={{ paddingVertical: SPACING.lg, alignItems: 'center' }}>
          <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.textSecondary, textAlign: 'center' }}>
            Not enough activity yet to rank anyone here.
          </Text>
        </View>
      ) : (
        <>
          {top3.length > 0 && (
            <View className="flex-row items-end" style={{ marginTop: SPACING.sm, marginBottom: SPACING.md }}>
              {PODIUM_ORDER.map((rank) => {
                const entry = top3.find((e) => e.rank === rank);
                return <PodiumSlot key={rank} entry={entry} category={category} colors={colors} isMe={entry?.uid === uid} />;
              })}
            </View>
          )}

          {rest.length > 0 && (
            <View>
              {rest.map((entry, i) => (
                <TouchableOpacity key={entry.uid} activeOpacity={0.7} onPress={() => onSelectUser?.(entry)}>
                  <CompactRow entry={{ ...entry, category }} colors={colors} isMe={entry.uid === uid} isLast={i === rest.length - 1 && !onSeeAll} />
                </TouchableOpacity>
              ))}
            </View>
          )}

          {previewLimit && restFull.length > previewLimit && onSeeAll && (
            <TouchableOpacity onPress={() => { Haptics.selectionAsync(); onSeeAll(categoryKey); }} style={{ paddingVertical: SPACING.sm, alignItems: 'center' }}>
              <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.primary }}>See full leaderboard</Text>
            </TouchableOpacity>
          )}

          {myRank && !iAmInTop100 && (
            <View
              style={{
                marginTop: SPACING.md, paddingTop: SPACING.sm, borderTopWidth: 1, borderTopColor: colors.border,
              }}
            >
              <Text style={{ ...TYPOGRAPHY.overline, color: colors.textSecondary, marginBottom: 6 }}>Your rank</Text>
              <CompactRow entry={{ ...myRank, category }} colors={colors} isMe isLast />
            </View>
          )}
        </>
      )}
    </View>
  );
}
