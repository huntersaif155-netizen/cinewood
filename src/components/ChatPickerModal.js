import React, { useEffect, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, FlatList, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { BlurView } from 'expo-blur';
import { X, Users } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { getUserChatsOnce } from '../services/db';
import { auth } from '../services/firebase';

function Avatar({ uri, isGroup, name, colors }) {
  if (isGroup) {
    return (
      <View style={{ width: 44, height: 44, borderRadius: 999, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }}>
        <Users size={18} color={colors.textSecondary} />
      </View>
    );
  }
  return uri ? (
    // memory-disk: friends' DPs get cached to phone storage after the
    // first load, so reopening this picker doesn't re-hit Cloudinary for
    // every avatar again — same policy the chats list already uses.
    <Image source={{ uri }} style={{ width: 44, height: 44, borderRadius: 999 }} contentFit="cover" cachePolicy="memory-disk" />
  ) : (
    <View style={{ width: 44, height: 44, borderRadius: 999, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#fff', fontFamily: 'Nunito-Bold', fontSize: 16 }}>{(name || '?')[0]?.toUpperCase()}</Text>
    </View>
  );
}

export default function ChatPickerModal({ visible, onClose, onSelect }) {
  const colors = useThemeColors();
  const [chats, setChats] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!visible) return;
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    setLoading(true);
    getUserChatsOnce(uid).then((list) => {
      setChats(list.sort((a, b) => (b.updatedAt?.seconds || 0) - (a.updatedAt?.seconds || 0)));
      setLoading(false);
    }).catch(() => setLoading(false));
  }, [visible]);

  const handleSelect = (chat) => {
    Haptics.selectionAsync();
    const isGroup = chat.type === 'group';
    const otherId = !isGroup ? (chat.memberIds || []).find((id) => id !== auth.currentUser?.uid) : null;
    const other = otherId ? chat.members?.[otherId] : null;
    onSelect(chat.id, {
      title: isGroup ? (chat.groupName || 'Group chat') : (other?.name || 'Chat'),
    });
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <BlurView intensity={45} tint="dark" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <View style={{ width: '100%', maxWidth: 380, maxHeight: '75%', borderRadius: 22, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, padding: 20 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
            <Text style={{ color: colors.text, ...TYPOGRAPHY.headingXS }}>Share to...</Text>
            <TouchableOpacity onPress={onClose} style={{ padding: 4 }}>
              <X size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {loading ? (
            <ActivityIndicator color={colors.primary} style={{ marginVertical: 24 }} />
          ) : chats.length === 0 ? (
            <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, marginVertical: 20 }}>
              Start a chat with someone first to share picks with them.
            </Text>
          ) : (
            <FlatList
              data={chats}
              keyExtractor={(c) => c.id}
              renderItem={({ item }) => {
                const isGroup = item.type === 'group';
                const otherId = !isGroup ? (item.memberIds || []).find((id) => id !== auth.currentUser?.uid) : null;
                const other = otherId ? item.members?.[otherId] : null;
                const title = isGroup ? (item.groupName || 'Group chat') : (other?.name || 'Someone');
                return (
                  <TouchableOpacity
                    onPress={() => handleSelect(item)}
                    activeOpacity={0.7}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9 }}
                  >
                    <Avatar uri={other?.photoURL} isGroup={isGroup} name={title} colors={colors} />
                    <Text style={{ color: colors.text, ...TYPOGRAPHY.bodySmallBold }}>{title}</Text>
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
