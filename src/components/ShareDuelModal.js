import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator, FlatList, Modal, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { Image } from 'expo-image';
import { BlurView } from 'expo-blur';
import { Swords, X } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { getFriends, createOrGetDirectChat, unhideChatForUser } from '../services/db';
import { useThemeColors } from '../theme/palette';
import { SPACING, TYPOGRAPHY } from '../theme/tokens';

// Same shape/flow as AttachToChatModal, but for sharing a Duel into a chat
// instead of a title, picks a friend, opens/creates the direct chat, and
// hands off an `attachedDuel` route param for ChatScreen to turn into a
// real message (see sendDuelCardMessage in services/db.js).
export default function ShareDuelModal({ visible, onClose, navigation, sender, duelCard }) {
  const colors = useThemeColors();
  const [friends, setFriends] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [openingFriendId, setOpeningFriendId] = useState(null);

  useEffect(() => {
    if (!visible || !sender?.uid) return undefined;
    let active = true;
    setLoading(true);
    setLoadError(null);
    getFriends(sender.uid)
      .then((results) => { if (active) setFriends(results); })
      .catch((error) => { if (active) setLoadError(error?.message || "Couldn't load friends."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [visible, sender?.uid]);

  const shareWithFriend = async (friend) => {
    if (!sender?.uid || openingFriendId) return;
    Haptics.selectionAsync();
    setOpeningFriendId(friend.id);
    try {
      const chat = await createOrGetDirectChat(
        { uid: sender.uid, name: sender.displayName || 'You', photoURL: sender.photoURL || null },
        { uid: friend.id, name: friend.name || 'Someone', photoURL: friend.photoURL || null }
      );
      if (chat.hiddenFor?.[sender.uid]) await unhideChatForUser(chat.id, sender.uid);
      onClose();
      navigation.navigate('Chat', {
        chatId: chat.id,
        title: friend.name || 'Chat',
        photoURL: friend.photoURL || null,
        isGroup: false,
        otherUserId: friend.id,
        attachedDuel: duelCard,
      });
    } catch (error) {
      setLoadError(error?.message || "Couldn't open this chat.");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    } finally {
      setOpeningFriendId(null);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <BlurView intensity={45} tint="dark" style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Swords size={16} color={colors.primary} />
              <Text style={[styles.title, { color: colors.text }]}>Share this Duel</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeButton} accessibilityRole="button" accessibilityLabel="Close">
              <X size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {loading ? (
            <ActivityIndicator color={colors.primary} style={styles.loading} />
          ) : loadError ? (
            <Text style={[TYPOGRAPHY.caption, { color: colors.textSecondary, marginVertical: SPACING.md }]}>{loadError}</Text>
          ) : friends.length === 0 ? (
            <Text style={[TYPOGRAPHY.caption, { color: colors.textSecondary, marginVertical: SPACING.md }]}>
              Add a friend first to share this duel in a chat.
            </Text>
          ) : (
            <FlatList
              data={friends}
              keyExtractor={(friend) => friend.id}
              style={styles.friendList}
              showsVerticalScrollIndicator={false}
              renderItem={({ item: friend }) => {
                const opening = openingFriendId === friend.id;
                return (
                  <TouchableOpacity
                    style={[styles.friendRow, { borderBottomColor: colors.border }]}
                    onPress={() => shareWithFriend(friend)}
                    disabled={!!openingFriendId}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                    accessibilityLabel={`Share duel with ${friend.name || 'friend'}`}
                  >
                    {friend.photoURL ? (
                      <Image source={{ uri: friend.photoURL }} style={styles.avatar} contentFit="cover" cachePolicy="disk" />
                    ) : (
                      <View style={[styles.avatar, { backgroundColor: colors.border }]} />
                    )}
                    <Text style={[styles.friendName, { color: colors.text }]} numberOfLines={1}>{friend.name || 'Someone'}</Text>
                    {opening && <ActivityIndicator size="small" color={colors.primary} />}
                  </TouchableOpacity>
                );
              }}
            />
          )}
        </View>
      </BlurView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 360, maxHeight: '70%', borderRadius: 22, borderWidth: 1, padding: 18 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  title: { fontFamily: 'Fredoka-SemiBold', fontSize: 16 },
  closeButton: { padding: 4 },
  loading: { marginVertical: 24 },
  friendList: { marginTop: 4 },
  friendRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: 1 },
  avatar: { width: 38, height: 38, borderRadius: 19 },
  friendName: { flex: 1, fontFamily: 'Nunito-Bold', fontSize: 14 },
});
