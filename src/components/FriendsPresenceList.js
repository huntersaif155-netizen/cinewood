import { prefetchProfile } from '../services/profileCache';
import React from 'react';
import { View, Text, TouchableOpacity, ScrollView } from 'react-native';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { SPACING, RADIUS, TYPOGRAPHY, shadow } from '../theme/tokens';
import { isPresenceOnline } from '../services/presence';

// Matches the "presence" doc shape services/presence.js already writes,
// { isOnline, lastActiveAt }. Distinct from components/FriendsActivityFeed,
// which shows *what friends rated*; this shows *who's around right now*,
// the panel from the home-screen sketch.
function timeAgoLabel(ts) {
  const lastActive = ts?.toDate ? ts.toDate() : (ts?.seconds ? new Date(ts.seconds * 1000) : null);
  if (!lastActive) return '';
  const diffMs = Date.now() - lastActive.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function initialOf(name) {
  return (name || '?').trim().charAt(0).toUpperCase() || '?';
}

function FriendRow({ friend, presence, onPress, colors, isLast, compact }) {
  const online = isPresenceOnline(presence);
  const avatarSize = compact ? 30 : 40;
  return (
    <TouchableOpacity
      activeOpacity={0.7}
      onPress={() => { Haptics.selectionAsync(); onPress?.(friend); }}
      className="flex-row items-center"
      style={{ paddingVertical: compact ? 6 : SPACING.sm, borderBottomWidth: isLast ? 0 : 1, borderBottomColor: colors.border }}
    >
      <View style={{ position: 'relative' }}>
        {friend.photoURL ? (
          <Image source={{ uri: friend.photoURL }} style={{ width: avatarSize, height: avatarSize, borderRadius: avatarSize / 2 }} contentFit="cover" cachePolicy="memory-disk" />
        ) : (
          <View style={{ width: avatarSize, height: avatarSize, borderRadius: avatarSize / 2, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: '#fff', fontFamily: 'Nunito-Bold', fontSize: compact ? 12 : 15 }}>{initialOf(friend.name)}</Text>
          </View>
        )}
        <View
          style={[
            styles.dot,
            compact && { width: 9, height: 9, borderRadius: 4.5 },
            { backgroundColor: online ? '#3DD16F' : colors.textSecondary, borderColor: colors.surface },
          ]}
        />
      </View>
      <View style={{ marginLeft: compact ? 8 : SPACING.sm, flex: 1 }}>
        <Text style={{ ...(compact ? TYPOGRAPHY.caption : TYPOGRAPHY.bodySmall), color: colors.text }} numberOfLines={1}>{friend.name}</Text>
        {!compact && (
          <Text style={{ ...TYPOGRAPHY.caption, color: online ? '#3DD16F' : colors.textSecondary }}>
            {online ? 'Active' : (presence?.lastActiveAt ? `Offline · ${timeAgoLabel(presence.lastActiveAt)}` : 'Offline')}
          </Text>
        )}
      </View>
    </TouchableOpacity>
  );
}

// friends: [{ id, name, photoURL }] (from getFriends)
// presenceByUser: { [id]: presence } (from getPresenceForUsers)
// compact: smaller rows, name-only (no Active/Offline line), for Home's
// narrower column, where the online dot alone already carries that.
// limit: caps how many rows render (mutually exclusive with scrollable).
// scrollable + maxHeight: for a friend list too long to show all of at
// once, scrolls its own rows within a fixed-height card instead of
// pushing the rest of Home down.
// onPress (on the whole card) is how Home opens the full Friends screen
// from a card this size.
export default function FriendsPresenceList({ friends, presenceByUser, onSelectFriend, compact, limit, scrollable, maxHeight, title, onPress }) {
  const colors = useThemeColors();
  // Warm up the profiles most likely to be opened next.
  React.useEffect(() => {
    (friends || []).slice(0, 5).forEach((f) => prefetchProfile(f.id));
  }, [friends]);
  if (!friends || friends.length === 0) return null;

  // Active friends first, most-recently-active among the offline ones
  // next, matches the sketch's ordering (Active, Active, Offline "2h ago").
  const sorted = [...friends].sort((a, b) => {
    const aOnline = isPresenceOnline(presenceByUser[a.id]);
    const bOnline = isPresenceOnline(presenceByUser[b.id]);
    if (aOnline !== bOnline) return aOnline ? -1 : 1;
    const aTs = presenceByUser[a.id]?.lastActiveAt?.toDate?.()?.getTime() || 0;
    const bTs = presenceByUser[b.id]?.lastActiveAt?.toDate?.()?.getTime() || 0;
    return bTs - aTs;
  });
  const shown = limit ? sorted.slice(0, limit) : sorted;

  const rows = shown.map((f, i) => (
    <FriendRow
      key={f.id}
      friend={f}
      presence={presenceByUser[f.id]}
      onPress={onSelectFriend}
      colors={colors}
      isLast={i === shown.length - 1}
      compact={compact}
    />
  ));

  const Wrapper = onPress ? TouchableOpacity : View;
  return (
    <Wrapper
      {...(onPress ? { activeOpacity: 0.88, onPress: () => { Haptics.selectionAsync(); onPress(); } } : {})}
      style={[
        { backgroundColor: colors.surface, borderRadius: RADIUS.md, paddingVertical: SPACING.sm, padding: compact ? SPACING.sm : 0, paddingHorizontal: SPACING.base, flex: compact ? 1 : undefined },
      ]}
    >
      {title && (
        <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.text, marginBottom: 6 }}>{title}</Text>
      )}
      {scrollable ? (
        <ScrollView style={{ maxHeight: maxHeight || 240 }} showsVerticalScrollIndicator={false} nestedScrollEnabled>
          {rows}
        </ScrollView>
      ) : rows}
    </Wrapper>
  );
}

const styles = {
  dot: {
    position: 'absolute', bottom: -1, right: -1,
    width: 12, height: 12, borderRadius: 6, borderWidth: 2,
  },
};
