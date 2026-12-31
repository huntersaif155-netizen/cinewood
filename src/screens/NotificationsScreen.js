import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, SectionList, TouchableOpacity, RefreshControl, Alert, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { Star, PlusCircle, UserPlus, Users, Bell, BellOff, ChevronRight, Sparkles, Send, Heart, Bookmark, ListMusic, Swords, Gavel, Trophy, Scale } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useFocusEffect } from '@react-navigation/native';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, SPACING } from '../theme/tokens';
import { getActivityFeedForUser, clearActivityFeed, markInboxRead } from '../services/db';
import { respondToRecommendation } from '../services/friendRecommendations';
import { markActivitySeen } from '../services/activitySeen';
import { auth } from '../services/firebase';

function timeAgo(ts) {
  if (!ts?.toDate) return '';
  const diffMs = Date.now() - ts.toDate().getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}d`;
}

function groupByDay(activity) {
  const groups = {};
  const todayKey = new Date().toDateString();
  const yesterdayKey = new Date(Date.now() - 86400000).toDateString();
  activity.forEach((item) => {
    const d = item.createdAt?.toDate ? item.createdAt.toDate() : new Date();
    const key = d.toDateString();
    if (!groups[key]) groups[key] = [];
    groups[key].push(item);
  });
  return Object.entries(groups).map(([key, data]) => ({
    title: key === todayKey ? 'Today' : key === yesterdayKey ? 'Yesterday' : key,
    data,
  }));
}

// Every notification the app actually writes has type 'rated' or
// 'added_content' (see logActivity call sites). This only exists as a safety
// net for any legacy inbox entries written before types/messages were
// stored, instead of just falling back to a generic bell, make a best
// guess from whatever fields the item does have so it still looks right.
function resolveType(item) {
  if (item.type === 'rated' || item.type === 'added_content' || item.type === 'friend_request' || item.type === 'friend_accept' || item.type === 'wrapped' || item.type === 'recommendation' || item.type === 'list_like' || item.type === 'list_save' || item.type === 'list_follow' || item.type === 'list_new_item'
    // Duels/Judges types, written by the cinewood-duels Worker (see its
    // routes/candidates.js, duels.js, invitations.js and cron/finalize.js).
    // These previously had no mapping here, so they all fell through to
    // the generic default below ("Someone did something with..."/Bell) ,
    // not broken, just unhelpful.
    || item.type === 'duel_candidate' || item.type === 'duel_started' || item.type === 'duel_voting_started'
    || item.type === 'duel_verdict' || item.type === 'judge_invited' || item.type === 'judge_of_the_arena') {
    return item.type;
  }
  if (item.extra?.stars) return 'rated';
  if (item.contentName) return 'added_content';
  return item.type || 'generic';
}

function activityMeta(type, colors) {
  switch (type) {
    case 'rated':
      return { Icon: Star, color: colors.secondary };
    case 'added_content':
      return { Icon: PlusCircle, color: colors.tertiary };
    case 'friend_request':
      return { Icon: UserPlus, color: colors.primary };
    case 'friend_accept':
      return { Icon: Users, color: colors.success };
    case 'wrapped':
      return { Icon: Sparkles, color: colors.primary };
    case 'recommendation':
      return { Icon: Send, color: colors.primary };
    case 'list_like':
      return { Icon: Heart, color: colors.lost };
    case 'list_save':
      return { Icon: Bookmark, color: colors.primary };
    case 'list_follow':
      return { Icon: Users, color: colors.primary };
    case 'list_new_item':
      return { Icon: ListMusic, color: colors.tertiary };
    case 'duel_candidate':
      return { Icon: Swords, color: colors.lost };
    case 'duel_started':
      return { Icon: Swords, color: colors.secondary };
    case 'duel_voting_started':
      return { Icon: Gavel, color: colors.tertiary };
    case 'duel_verdict':
      return { Icon: Trophy, color: colors.success };
    case 'judge_invited':
      return { Icon: Gavel, color: colors.primary };
    case 'judge_of_the_arena':
      return { Icon: Scale, color: colors.secondary };
    default:
      return { Icon: Bell, color: colors.textSecondary };
  }
}

function activityMessage(item, type) {
  if (item.message) return item.message;
  const name = item.userName || 'Someone';
  switch (type) {
    case 'rated': {
      const stars = item.extra?.stars;
      return stars ? `${name} rated ${item.contentName || 'a title'} ${stars}★` : `${name} rated ${item.contentName || 'a title'}`;
    }
    case 'added_content':
      return `${name} added ${item.contentName || 'a title'} to the library`;
    case 'friend_request':
      return `${name} sent you a friend request`;
    case 'friend_accept':
      return `${name} accepted your friend request`;
    case 'wrapped':
      return `Your ${item.extra?.label || 'Wrapped'} is here, see what your month looked like on Cinewood.`;
    case 'list_like':
      return `${name} liked "${item.contentName || 'your list'}"`;
    case 'list_save':
      return `${name} saved "${item.contentName || 'your list'}"`;
    case 'list_follow':
      return `${name} started following "${item.contentName || 'your list'}"`;
    case 'list_new_item':
      return `${name} added ${item.extra?.itemName || 'something new'} to "${item.contentName || 'a list you follow'}"`;
    case 'duel_candidate':
      return `You and ${name} rated ${item.contentName || 'a title'} very differently, start a Duel?`;
    case 'duel_started':
      return `Your Duel with ${name} over ${item.contentName || 'a title'} has begun`;
    case 'duel_voting_started':
      return item.extra?.auto
        ? `Your Duel over ${item.contentName || 'a title'} closed after a week, now up for a community vote`
        : `Your Duel over ${item.contentName || 'a title'} is now up for a community vote`;
    case 'duel_verdict':
      return item.extra?.result === 'draw'
        ? `Your Duel over ${item.contentName || 'a title'} ended in a draw`
        : item.extra?.result === 'insufficient_votes'
          ? `Your Duel over ${item.contentName || 'a title'} didn't get enough votes to decide`
          : item.extra?.won
            ? `You won your Duel over ${item.contentName || 'a title'}! 🏆`
            : `You lost your Duel over ${item.contentName || 'a title'}`;
    case 'judge_invited':
      return `${name} invited you to judge their Duel over ${item.contentName || 'a title'}`;
    case 'judge_of_the_arena':
      return "You're now a Judge of the Arena, check your badges 🏆";
    default:
      return `${name} did something with ${item.contentName || 'a title'}`;
  }
}

export default function NotificationsScreen({ navigation }) {
  const colors = useThemeColors();
  const [activity, setActivity] = useState([]);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [respondingId, setRespondingId] = useState(null);

  const load = useCallback(async () => {
    const user = auth.currentUser;
    if (!user) return;
    const a = await getActivityFeedForUser(user.uid);
    // "X added Y to the library" isn't useful to see as a notification ,
    // drop it here rather than at every write site, so it's gone from the
    // feed even for entries already sitting in Firestore from before.
    setActivity(a.filter((item) => item.type !== 'added_content'));
    setLoading(false);
    markActivitySeen();
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Mark items read on the way OUT, not on load, so the blue dot is still
  // visible for the visit where the user actually sees it, and only clears
  // for next time. Marking read on load would make it disappear instantly.
  useFocusEffect(
    useCallback(() => {
      return () => {
        const user = auth.currentUser;
        if (user) markInboxRead(user.uid).catch(() => {});
      };
    }, [])
  );

  useEffect(() => {
    navigation.setOptions({
      headerRight: () =>
        activity.length > 0 ? (
          <TouchableOpacity onPress={handleClearAll} style={{ marginRight: SPACING.base }}>
            <Text style={{ color: colors.primary, ...TYPOGRAPHY.bodySmallBold }}>Clear all</Text>
          </TouchableOpacity>
        ) : null,
    });
  }, [navigation, activity, colors.primary]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const handleClearAll = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert(
      'Clear all activity?',
      "This clears your activity feed. It won't affect other people's feeds.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: async () => {
            const user = auth.currentUser;
            if (!user) return;
            await clearActivityFeed(user.uid);
            setActivity([]);
          },
        },
      ]
    );
  };

  const handlePress = (item) => {
    const type = resolveType(item);
    if (type === 'wrapped') {
      Haptics.selectionAsync();
      navigation.navigate('Wrapped', {
        period: item.extra?.period || 'month',
        refDate: item.extra?.refDate,
        checkExpiry: true,
      });
      return;
    }
    if (type === 'judge_of_the_arena') {
      Haptics.selectionAsync();
      navigation.navigate('Badges');
      return;
    }
    if (type === 'duel_candidate') {
      Haptics.selectionAsync();
      navigation.navigate('Arena');
      return;
    }
    if (type === 'duel_started' || type === 'duel_voting_started' || type === 'duel_verdict' || type === 'judge_invited') {
      if (!item.extra?.duelId) return;
      Haptics.selectionAsync();
      navigation.navigate('DuelDetail', { duelId: item.extra.duelId });
      return;
    }
    if (!item.contentId) return;
    Haptics.selectionAsync();
    if (type === 'list_like' || type === 'list_save' || type === 'list_follow' || type === 'list_new_item') {
      navigation.navigate('ListDetail', { listId: item.contentId });
      return;
    }
    navigation.navigate('ContentDetail', { contentId: item.contentId });
  };

  const handleRespond = async (item, response) => {
    const user = auth.currentUser;
    if (!user || respondingId) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setRespondingId(item.id);
    try {
      await respondToRecommendation({
        recommendationId: item.extra?.recommendationId,
        inboxId: item.id,
        recipientId: user.uid,
        response,
      });
      setActivity((prev) => prev.map((a) => (
        a.id === item.id ? { ...a, extra: { ...a.extra, status: response } } : a
      )));
    } catch (err) {
      Alert.alert("Couldn't respond", err.message);
    } finally {
      setRespondingId(null);
    }
  };

  const sections = groupByDay(activity);

  return (
    <SectionList
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={activity.length === 0 ? { flexGrow: 1 } : { paddingBottom: SPACING.xl }}
      sections={sections}
      keyExtractor={(item) => item.id}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
      renderSectionHeader={({ section: { title } }) => (
        <Text
          style={{
            ...TYPOGRAPHY.captionBold, color: colors.textSecondary,
            textTransform: 'uppercase', letterSpacing: 0.5,
            paddingHorizontal: 20, paddingTop: SPACING.md, paddingBottom: 6,
            backgroundColor: colors.bg,
          }}
        >
          {title}
        </Text>
      )}
      renderItem={({ item }) => {
        const type = resolveType(item);
        const meta = activityMeta(type, colors);
        const isWrapped = type === 'wrapped';
        const isRecommendation = type === 'recommendation';
        const unread = (type === 'rated' || isWrapped) && item.read === false;

        if (isRecommendation) {
          const status = item.extra?.status || 'PENDING';
          return (
            <View style={{ paddingHorizontal: 20, paddingVertical: SPACING.md }}>
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => handlePress(item)}
                style={{ flexDirection: 'row', gap: SPACING.md }}
              >
                {item.extra?.posterUrl ? (
                  <Image source={{ uri: item.extra.posterUrl }} style={{ width: 52, height: 78, borderRadius: 8, backgroundColor: colors.surface }} />
                ) : (
                  <View style={{ width: 52, height: 78, borderRadius: 8, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }}>
                    <Send size={18} color={colors.textSecondary} />
                  </View>
                )}
                <View style={{ flex: 1, justifyContent: 'center' }}>
                  <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.primary, marginBottom: 2 }}>
                    {item.userName || 'Someone'} recommended this to you
                  </Text>
                  <Text style={{ ...TYPOGRAPHY.titleSmall, color: colors.text }} numberOfLines={2}>
                    {item.contentName}
                  </Text>
                  <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 2, fontFamily: 'Nunito' }}>{timeAgo(item.createdAt)}</Text>
                </View>
              </TouchableOpacity>

              {status === 'PENDING' ? (
                <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                  <TouchableOpacity
                    onPress={() => handleRespond(item, 'I_WILL')}
                    disabled={respondingId === item.id}
                    activeOpacity={0.85}
                    style={{ flex: 1, backgroundColor: colors.primary, borderRadius: 12, paddingVertical: 9, alignItems: 'center' }}
                  >
                    {respondingId === item.id ? <ActivityIndicator size="small" color="#fff" /> : (
                      <Text style={{ color: '#fff', ...TYPOGRAPHY.captionBold }}>I will</Text>
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => handleRespond(item, 'NOT_FOR_ME')}
                    disabled={respondingId === item.id}
                    activeOpacity={0.85}
                    style={{ flex: 1, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingVertical: 9, alignItems: 'center' }}
                  >
                    <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.captionBold }}>Not for me</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <Text style={{ marginTop: SPACING.sm, ...TYPOGRAPHY.captionBold, color: colors.textSecondary }}>
                  You said: {status === 'I_WILL' ? 'I will 👍' : 'Not for me'}
                </Text>
              )}
            </View>
          );
        }

        return (
          <TouchableOpacity
            className="flex-row items-center gap-2.5"
            style={[
              { paddingHorizontal: 20, paddingVertical: 10 },
              // Wrapped gets a subtle tinted background so it visually
              // stands apart from ordinary friend-activity rows, not
              // flashy, just enough to say "this one's different."
              isWrapped && { backgroundColor: `${colors.primary}0D` },
            ]}
            activeOpacity={item.contentId || isWrapped ? 0.6 : 1}
            onPress={() => handlePress(item)}
          >
            <View
              className="items-center justify-center"
              style={{
                width: 34, height: 34, borderRadius: 17, position: 'relative',
                backgroundColor: isWrapped ? `${meta.color}33` : `${meta.color}22`,
                borderWidth: isWrapped ? 1 : 0, borderColor: `${meta.color}55`,
              }}
            >
              <meta.Icon size={17} color={meta.color} />
              {unread && (
                <View
                  style={{
                    position: 'absolute', top: -1, right: -1, width: 10, height: 10, borderRadius: 5,
                    backgroundColor: colors.primary, borderWidth: 1.5, borderColor: colors.bg,
                  }}
                />
              )}
            </View>
            <View style={{ flex: 1 }}>
              {isWrapped && (
                <Text style={{ ...TYPOGRAPHY.overline, color: colors.primary, letterSpacing: 0.3, marginBottom: 1 }}>
                  YOUR WRAPPED
                </Text>
              )}
              <Text style={{ fontFamily: isWrapped ? 'Nunito-Bold' : 'Nunito', fontSize: 15, color: colors.text }} numberOfLines={2}>
                {activityMessage(item, type)}
              </Text>
              <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 2, fontFamily: 'Nunito' }}>{timeAgo(item.createdAt)}</Text>
            </View>
            {(item.contentId || isWrapped) && (
              <ChevronRight size={16} color={colors.textSecondary} style={{ marginLeft: SPACING.xs }} />
            )}
          </TouchableOpacity>
        );
      }}
      ItemSeparatorComponent={() => (
        <View style={{ height: 1, backgroundColor: colors.border, marginLeft: 20 + 34 + 8 }} />
      )}
      ListEmptyComponent={
        !loading && (
          <View className="flex-1 items-center justify-center gap-3" style={{ paddingHorizontal: SPACING.xl }}>
            <BellOff size={40} color={colors.textSecondary} />
            <Text style={{ textAlign: 'center', color: colors.textSecondary, fontSize: 14, lineHeight: 20, fontFamily: 'Nunito' }}>
              Nothing here yet.{'\n'}Friend activity will show up as it happens.
            </Text>
          </View>
        )
      }
    />
  );
}
