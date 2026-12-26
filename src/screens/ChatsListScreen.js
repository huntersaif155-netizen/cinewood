import React, { useEffect, useLayoutEffect, useState, useCallback, useMemo } from 'react';
import { View, Text, FlatList, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { Users, Search, Trash2, X } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { auth } from '../services/firebase';
import { listenToUserChats, clearChatForUser, unhideChatForUser, getFriendsForChatSearch, createOrGetDirectChat, getUserProfile, getUsersByIds } from '../services/db';
import { getCachedChatList, setCachedChatList, clearCachedMessages } from '../services/chatCache';
import { useThemeColors } from '../theme/palette';
import { shadow, TYPOGRAPHY, SPACING } from '../theme/tokens';
import Buttercup from '../components/Buttercup';
import LibrarySearchBar from '../components/LibrarySearchBar';
import ConfirmModal from '../components/ConfirmModal';

function Avatar({ uri, name, size = 52, isGroup, colors }) {
  if (isGroup) {
    return (
      <View
        className="items-center justify-center"
        style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.primary }}
      >
        <Users size={size * 0.45} color="#fff" />
      </View>
    );
  }
  return uri ? (
    <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2 }} contentFit="cover" transition={150} cachePolicy="memory-disk" />
  ) : (
    <View
      className="items-center justify-center"
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.primary }}
    >
      <Text style={{ color: '#fff', fontFamily: 'Nunito-Bold', fontSize: size * 0.4 }}>
        {(name || '?')[0]?.toUpperCase()}
      </Text>
    </View>
  );
}

function timeAgo(ts) {
  if (!ts?.toDate) return '';
  const diffMs = Date.now() - ts.toDate().getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return ts.toDate().toLocaleDateString();
}

export default function ChatsListScreen({ navigation }) {
  const colors = useThemeColors();
  const user = auth.currentUser;
  const [chats, setChats] = useState([]);
  const [loading, setLoading] = useState(true);

  // Long-press select mode — WhatsApp-style: tap-hold a direct chat to
  // select it, tap the trash icon that replaces the header to delete it.
  // "Delete" clears the chat history from just this user's side and removes
  // it from just their own Chats list (clearChatForUser) — the other
  // member's copy is untouched. Only one conversation selectable at a time.
  const [selectedChatId, setSelectedChatId] = useState(null);
  const [confirmVisible, setConfirmVisible] = useState(false);

  // Search — friends only, reusing getFriends() via getFriendsForChatSearch
  // rather than a new query. This is purely a "find someone in a long
  // friends list" picker: the full list loads the moment search opens,
  // and typing just filters it client-side.
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [allFriends, setAllFriends] = useState([]);
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [startingChatFor, setStartingChatFor] = useState(null);

  const handleConfirmDelete = useCallback(() => {
    if (!selectedChatId || !user) return;
    const id = selectedChatId;
    setConfirmVisible(false);
    setSelectedChatId(null);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    // Optimistic local removal — the listener will also reflect it once the
    // write lands, this just avoids the row lingering for a moment.
    setChats((prev) => prev.filter((c) => c.id !== id));
    clearChatForUser(id, user.uid).catch(() => {});
    clearCachedMessages(id);
  }, [selectedChatId, user]);

  const handleDeletePress = useCallback(() => {
    if (!selectedChatId) return;
    setConfirmVisible(true);
  }, [selectedChatId]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        selectedChatId ? (
          <TouchableOpacity onPress={handleDeletePress} style={{ padding: 6 }}>
            <Trash2 size={22} color={colors.lost} />
          </TouchableOpacity>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <TouchableOpacity onPress={() => setSearchOpen((v) => !v)} style={{ padding: 6 }}>
              {searchOpen ? <X size={22} color={colors.primary} /> : <Search size={22} color={colors.primary} />}
            </TouchableOpacity>
            <TouchableOpacity onPress={() => navigation.navigate('NewGroup')} style={{ padding: 6 }}>
              <Users size={22} color={colors.primary} />
            </TouchableOpacity>
          </View>
        )
      ),
      headerLeft: selectedChatId
        ? () => (
            <TouchableOpacity onPress={() => setSelectedChatId(null)} style={{ padding: 6 }}>
              <X size={22} color={colors.text} />
            </TouchableOpacity>
          )
        : undefined,
    });
  }, [navigation, colors.primary, colors.lost, colors.text, selectedChatId, searchOpen, handleDeletePress]);

  // Cache-then-listen (see services/chatCache.js) — same reasoning as
  // ChatScreen: shows the list you last saw instantly, instead of a
  // spinner every time this tab is opened while listenToUserChats' first
  // snapshot comes back over the network.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    getCachedChatList(user.uid).then((cached) => {
      if (cancelled || !cached || !cached.length) return;
      setChats((prev) => (prev.length ? prev : cached));
      setLoading((prevLoading) => (prevLoading ? false : prevLoading));
    });
    return () => { cancelled = true; };
  }, [user?.uid]);

  useEffect(() => {
    if (!user) return;
    const unsub = listenToUserChats(user.uid, (list) => {
      setChats(list);
      setLoading(false);
      if (list.length) setCachedChatList(user.uid, list);

      // The `members` map on each chat doc is a snapshot from whenever it
      // was last synced (see openChat's resync below) — it can lag behind
      // someone's actual current name/photo until that chat is opened.
      // Patch the list-row display with everyone's current profile so the
      // thumbnail here is never stale, without touching the chat docs
      // themselves (that resync still only happens from openChat).
      const otherIds = [...new Set(
        list
          .filter((c) => c.type !== 'group')
          .map((c) => (c.memberIds || []).find((id) => id !== user.uid))
          .filter(Boolean)
      )];
      if (!otherIds.length) return;
      getUsersByIds(otherIds).then((fresh) => {
        if (!fresh.size) return;
        setChats((prev) => prev.map((c) => {
          const otherId = c.type !== 'group' ? (c.memberIds || []).find((id) => id !== user.uid) : null;
          const live = otherId && fresh.get(otherId);
          if (!live || !c.members?.[otherId]) return c;
          return { ...c, members: { ...c.members, [otherId]: { ...c.members[otherId], name: live.name || c.members[otherId].name, photoURL: live.photoURL ?? c.members[otherId].photoURL } } };
        }));
      }).catch(() => {});
    });
    return unsub;
  }, [user?.uid]);

  // Load the full friends list once, the moment search opens — not per
  // keystroke. Typing filters this client-side (see filteredFriends below).
  useEffect(() => {
    if (!searchOpen || !user) return;
    setFriendsLoading(true);
    getFriendsForChatSearch(user.uid)
      .then(setAllFriends)
      .catch(() => setAllFriends([]))
      .finally(() => setFriendsLoading(false));
  }, [searchOpen, user?.uid]);

  const filteredFriends = useMemo(() => {
    const trimmed = searchText.trim().toLowerCase();
    if (!trimmed) return allFriends;
    return allFriends.filter((f) => (f.name || '').toLowerCase().includes(trimmed));
  }, [allFriends, searchText]);

  const closeSearch = () => {
    setSearchOpen(false);
    setSearchText('');
  };

  const openChat = async (chat) => {
    if (selectedChatId) {
      // Tapping any row while in select mode toggles selection instead of
      // opening the chat — matches the long-press-then-tap-to-toggle
      // pattern used for message multi-select elsewhere in the app.
      setSelectedChatId((id) => (id === chat.id ? null : chat.id));
      return;
    }
    const isGroup = chat.type === 'group';
    const otherId = !isGroup ? (chat.memberIds || []).find((id) => id !== user.uid) : null;
    const cachedOther = otherId ? chat.members?.[otherId] : null;

    // Opening an *existing* conversation used to skip createOrGetDirectChat
    // entirely (that only ran for brand-new chats started from search), so
    // the resync fix there never actually applied to any chat someone
    // already had — which is most chats. Fetching the friend's current
    // profile here, right before navigating, means the header and message
    // list always show whatever their photo/name actually is right now,
    // not whatever was cached on the chat doc whenever it was last synced.
    let other = cachedOther;
    if (otherId) {
      const fresh = await getUserProfile(otherId).catch(() => null);
      if (fresh) {
        other = { name: fresh.displayName || fresh.name || cachedOther?.name, photoURL: fresh.photoURL || null };
        createOrGetDirectChat(
          { uid: user.uid, name: user.displayName || 'You', photoURL: user.photoURL || null },
          { uid: otherId, name: other.name, photoURL: other.photoURL },
        ).catch(() => {});
      }
    }

    navigation.navigate('Chat', {
      chatId: chat.id,
      title: isGroup ? (chat.groupName || 'Group chat') : (other?.name || 'Chat'),
      photoURL: isGroup ? null : other?.photoURL || null,
      isGroup,
      otherUserId: otherId,
    });
  };

  const handleLongPress = (chat) => {
    if (chat.type === 'group') return; // scoped to direct chats, per spec
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setSelectedChatId(chat.id);
  };

  // Opening a friend from search: jump into the existing direct chat if
  // there is one, or create one fresh — same as tapping a friend anywhere
  // else in the app.
  const openFriend = async (friend) => {
    if (!user) return;
    Haptics.selectionAsync();
    setStartingChatFor(friend.uid);
    try {
      let chatId = friend.chatId;
      if (chatId) {
        // Un-hides the chat if this user had previously deleted it — never
        // restores old messages, see clearChatForUser/unhideChatForUser.
        await unhideChatForUser(chatId, user.uid);
      } else {
        const chat = await createOrGetDirectChat(
          { uid: user.uid, name: user.displayName, photoURL: user.photoURL },
          { uid: friend.uid, name: friend.name, photoURL: friend.photoURL }
        );
        chatId = chat.id;
      }
      closeSearch();
      navigation.navigate('Chat', {
        chatId,
        title: friend.name || 'Chat',
        photoURL: friend.photoURL || null,
        isGroup: false,
        otherUserId: friend.uid,
      });
    } finally {
      setStartingChatFor(null);
    }
  };

  const renderItem = ({ item }) => {
    const isGroup = item.type === 'group';
    const otherId = !isGroup ? (item.memberIds || []).find((id) => id !== user.uid) : null;
    const other = otherId ? item.members?.[otherId] : null;
    const title = isGroup ? (item.groupName || 'Group chat') : (other?.name || 'Someone');
    // `lastMessage` is shared by both participants on the chat doc — after
    // this user clears the chat (clearChatForUser sets clearedAt for just
    // them), it's still sitting there with the old text, since wiping it
    // outright would also blank the *other* person's preview, who hasn't
    // cleared anything. Ignore it here if it predates this user's own
    // clearedAt, so a freshly-cleared/reopened chat reads as empty instead
    // of showing a message from before the clear.
    const clearedAt = item.clearedAt?.[user.uid]?.toDate?.();
    const lastMsgTime = item.lastMessage?.createdAt?.toDate?.();
    const lastMessage = (clearedAt && lastMsgTime && lastMsgTime <= clearedAt) ? null : item.lastMessage;
    const lastReadTs = item.lastRead?.[user.uid];
    const isUnread =
      lastMessage &&
      lastMessage.senderId !== user.uid &&
      (!lastReadTs?.toDate || (lastMessage.createdAt?.toDate && lastMessage.createdAt.toDate() > lastReadTs.toDate()));
    const isSelected = selectedChatId === item.id;

    return (
      <TouchableOpacity
        className="flex-row items-center border-b"
        style={{
          paddingHorizontal: 20, paddingVertical: 10, borderColor: colors.border,
          backgroundColor: isSelected ? `${colors.primary}18` : 'transparent',
        }}
        activeOpacity={0.7}
        onPress={() => openChat(item)}
        onLongPress={() => handleLongPress(item)}
        delayLongPress={350}
      >
        <Avatar uri={other?.photoURL} name={title} isGroup={isGroup} colors={colors} />
        <View style={{ flex: 1, marginLeft: SPACING.md }}>
          <Text
            style={{ fontSize: 15, color: colors.text, fontFamily: isUnread ? 'Nunito-Bold' : 'Nunito' }}
            numberOfLines={1}
          >
            {title}
          </Text>
          <Text
            style={{
              fontSize: 13, fontFamily: isUnread ? 'Nunito-Bold' : 'Nunito',
              color: isUnread ? colors.text : colors.textSecondary,
            }}
            numberOfLines={1}
          >
            {lastMessage
              ? `${lastMessage.senderId === user.uid ? 'You: ' : ''}${lastMessage.text}`
              : 'Say hello 👋'}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 6 }}>
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>
            {timeAgo(lastMessage?.createdAt || item.updatedAt)}
          </Text>
          {isUnread && !isSelected && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary }} />}
        </View>
      </TouchableOpacity>
    );
  };

  const renderFriend = ({ item }) => (
    <TouchableOpacity
      onPress={() => openFriend(item)}
      activeOpacity={0.7}
      disabled={startingChatFor === item.uid}
      style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 10 }}
    >
      <Avatar uri={item.photoURL} name={item.name} colors={colors} size={44} />
      <Text style={{ flex: 1, marginLeft: SPACING.md, fontSize: 15, color: colors.text, fontFamily: 'Nunito-Bold' }} numberOfLines={1}>
        {item.name}
      </Text>
      {startingChatFor === item.uid && <ActivityIndicator color={colors.primary} size="small" />}
    </TouchableOpacity>
  );

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center" style={{ backgroundColor: colors.bg }}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <View className="flex-1" style={{ backgroundColor: colors.bg }}>
      {searchOpen && (
        <View style={{ paddingHorizontal: 20, paddingTop: SPACING.md }}>
          <LibrarySearchBar value={searchText} onChange={setSearchText} placeholder="Search friends" />
        </View>
      )}

      {searchOpen ? (
        friendsLoading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: SPACING.lg }} />
        ) : filteredFriends.length === 0 ? (
          <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, textAlign: 'center', marginTop: SPACING.lg }}>
            {allFriends.length === 0 ? 'Add some friends first to start a chat.' : `No friends match "${searchText.trim()}"`}
          </Text>
        ) : (
          <FlatList
            data={filteredFriends}
            keyExtractor={(item) => item.uid}
            renderItem={renderFriend}
            keyboardShouldPersistTaps="handled"
          />
        )
      ) : (
        <FlatList
          data={chats}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={chats.length === 0 ? { flex: 1 } : { paddingBottom: SPACING.xl }}
          removeClippedSubviews
          initialNumToRender={15}
          windowSize={7}
          ListEmptyComponent={
            <View className="flex-1 items-center justify-center" style={{ paddingHorizontal: SPACING.xl }}>
              <Buttercup size={72} pose="sleepy" />
              <Text style={{ ...TYPOGRAPHY.body, color: colors.text, marginTop: SPACING.md, textAlign: 'center' }}>
                No conversations yet
              </Text>
              <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: SPACING.xs, textAlign: 'center', maxWidth: 240 }}>
                Message a friend to start a chat and talk about what to watch next.
              </Text>
              <TouchableOpacity
                className="rounded-full"
                style={[{ marginTop: 20, backgroundColor: colors.primary, paddingHorizontal: 20, paddingVertical: 10 }, shadow(colors, 'card')]}
                onPress={() => navigation.navigate('Home', { screen: 'Friends' })}
              >
                <Text style={{ color: '#fff', fontFamily: 'Nunito-Bold' }}>Go to Friends</Text>
              </TouchableOpacity>
            </View>
          }
        />
      )}

      <ConfirmModal
        visible={confirmVisible}
        title="Delete this conversation?"
        message="This can't be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={handleConfirmDelete}
        onCancel={() => setConfirmVisible(false)}
      />
    </View>
  );
}
