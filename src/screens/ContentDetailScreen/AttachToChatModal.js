import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator, FlatList, Modal, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { Image } from 'expo-image';
import { BlurView } from 'expo-blur';
import { MessageCircle, X } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { getFriends, createOrGetDirectChat, unhideChatForUser } from '../../services/db';
import { useThemeColors } from '../../theme/palette';
import { SPACING, TYPOGRAPHY } from '../../theme/tokens';

export default function AttachToChatModal({ visible, onClose, navigation, sender, content }) {
  const colors = useThemeColors();
  // `content` is usually one card, but the watchlist's multi-select
  // passes an array to attach several titles to the same chat in one go.
  const count = Array.isArray(content) ? content.length : 1;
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
      .then((results) => {
        if (active) setFriends(results);
      })
      .catch((error) => {
        if (active) setLoadError(error?.message || "Couldn't load friends.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [visible, sender?.uid]);

  const openChatWithTitle = async (friend) => {
    if (!sender?.uid || openingFriendId) return;
    Haptics.selectionAsync();
    setOpeningFriendId(friend.id);
    try {
      const chat = await createOrGetDirectChat(
        {
          uid: sender.uid,
          name: sender.displayName || 'You',
          photoURL: sender.photoURL || null,
        },
        {
          uid: friend.id,
          name: friend.name || 'Someone',
          photoURL: friend.photoURL || null,
        }
      );
      if (chat.hiddenFor?.[sender.uid]) {
        await unhideChatForUser(chat.id, sender.uid);
      }
      onClose();
      navigation.navigate('Chat', {
        chatId: chat.id,
        title: friend.name || 'Chat',
        photoURL: friend.photoURL || null,
        isGroup: false,
        otherUserId: friend.id,
        attachedContent: content,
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
            <Text style={[styles.title, { color: colors.text }]}>
              {count > 1 ? `Attach ${count} titles to a chat` : 'Attach to a chat'}
            </Text>
            <TouchableOpacity onPress={onClose} style={styles.closeButton} accessibilityRole="button" accessibilityLabel="Close">
              <X size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {loading ? (
            <ActivityIndicator color={colors.primary} style={styles.loading} />
          ) : loadError ? (
            <Text style={[TYPOGRAPHY.caption, { color: colors.textSecondary, marginVertical: SPACING.md }]}>
              {loadError}
            </Text>
          ) : friends.length === 0 ? (
            <Text style={[TYPOGRAPHY.caption, { color: colors.textSecondary, marginVertical: SPACING.md }]}>
              Add a friend first to attach this title in a chat.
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
                    onPress={() => openChatWithTitle(friend)}
                    disabled={!!openingFriendId}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                    accessibilityLabel={`Attach ${count > 1 ? 'titles' : 'title'} in chat with ${friend.name || 'friend'}`}
                  >
                    {friend.photoURL ? (
                      <Image
                        source={{ uri: friend.photoURL }}
                        style={styles.avatar}
                        contentFit="cover"
                        cachePolicy="disk"
                      />
                    ) : (
                      <View style={[styles.avatar, styles.avatarFallback, { backgroundColor: colors.primary }]}>
                        <Text style={styles.avatarInitial}>{(friend.name || '?')[0]?.toUpperCase()}</Text>
                      </View>
                    )}
                    <Text style={[styles.friendName, { color: colors.text }]} numberOfLines={1}>
                      {friend.name || 'Friend'}
                    </Text>
                    {opening ? (
                      <ActivityIndicator size="small" color={colors.primary} />
                    ) : (
                      <MessageCircle size={19} color={colors.primary} />
                    )}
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
  card: { width: '100%', maxWidth: 380, maxHeight: 460, borderRadius: 22, borderWidth: 1, padding: 20 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: SPACING.sm },
  title: { ...TYPOGRAPHY.headingXS },
  closeButton: { padding: 4 },
  loading: { marginVertical: 24 },
  friendList: { maxHeight: 360 },
  friendRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth },
  avatar: { width: 40, height: 40, borderRadius: 20 },
  avatarFallback: { alignItems: 'center', justifyContent: 'center' },
  avatarInitial: { color: '#fff', fontFamily: 'Nunito-Bold', fontSize: 16 },
  friendName: { ...TYPOGRAPHY.bodySmallBold, flex: 1, marginLeft: 10, marginRight: SPACING.sm },
});
