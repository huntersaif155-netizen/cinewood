import React, { useEffect, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, ScrollView, StyleSheet, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { BlurView } from 'expo-blur';
import { X, Send, Check } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { getFriends } from '../services/db';
import { sendRecommendation } from '../services/friendRecommendations';

function Avatar({ uri, name, colors, size = 40 }) {
  return uri ? (
    <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2 }} contentFit="cover" cachePolicy="memory-disk" />
  ) : (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#fff', fontFamily: 'Nunito-Bold', fontSize: size * 0.4 }}>{(name || '?')[0]?.toUpperCase()}</Text>
    </View>
  );
}

// content: { id, name, thumbnailUrl } — whatever ContentDetailScreen
// already has in state. Only friends are ever listed here (see getFriends
// / sendRecommendation's own friend check).
export default function RecommendModal({ visible, onClose, sender, content }) {
  const colors = useThemeColors();
  const [friends, setFriends] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sentTo, setSentTo] = useState(new Set());
  const [sendingId, setSendingId] = useState(null);

  useEffect(() => {
    if (!visible || !sender?.uid) return;
    setLoading(true);
    getFriends(sender.uid).then((fr) => { setFriends(fr); setLoading(false); }).catch(() => setLoading(false));
  }, [visible, sender?.uid]);

  const handleSend = async (friend) => {
    if (sentTo.has(friend.id) || sendingId) return;
    Haptics.selectionAsync();
    setSendingId(friend.id);
    try {
      await sendRecommendation({ sender, recipientId: friend.id, content });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setSentTo((prev) => new Set(prev).add(friend.id));
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      // Already-recommended / not-a-friend errors are informational, not
      // scary — surfaced inline rather than a blocking alert.
      setFriends((prev) => prev.map((f) => (f.id === friend.id ? { ...f, error: err.message } : f)));
    } finally {
      setSendingId(null);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <BlurView intensity={45} tint="dark" style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
            <Text style={{ color: colors.text, ...TYPOGRAPHY.headingXS }}>Recommend to a friend</Text>
            <TouchableOpacity onPress={onClose} style={{ padding: 4 }}>
              <X size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {loading ? (
            <ActivityIndicator color={colors.primary} style={{ marginVertical: 20 }} />
          ) : friends.length === 0 ? (
            <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, marginVertical: 20 }}>
              Add some friends first — recommendations are just for your Cinewood friends.
            </Text>
          ) : (
            <ScrollView style={{ maxHeight: 360 }} showsVerticalScrollIndicator={false}>
              {friends.map((f) => {
                const sent = sentTo.has(f.id);
                return (
                  <View key={f.id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8 }}>
                    <Avatar uri={f.photoURL} name={f.name} colors={colors} />
                    <View style={{ flex: 1, marginLeft: 10 }}>
                      <Text style={{ color: colors.text, ...TYPOGRAPHY.bodySmallBold }}>{f.name || 'Friend'}</Text>
                      {f.error && (
                        <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.micro }}>{f.error}</Text>
                      )}
                    </View>
                    <TouchableOpacity
                      onPress={() => handleSend(f)}
                      disabled={sent || sendingId === f.id}
                      activeOpacity={0.8}
                      style={[
                        styles.sendBtn,
                        { backgroundColor: sent ? colors.bg : colors.primary, borderColor: sent ? colors.border : colors.primary, borderWidth: sent ? 1 : 0 },
                      ]}
                    >
                      {sendingId === f.id ? (
                        <ActivityIndicator size="small" color={sent ? colors.text : '#fff'} />
                      ) : sent ? (
                        <Check size={15} color={colors.success} />
                      ) : (
                        <Send size={15} color="#fff" />
                      )}
                    </TouchableOpacity>
                  </View>
                );
              })}
            </ScrollView>
          )}
        </View>
      </BlurView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 380, borderRadius: 22, borderWidth: 1, padding: 20 },
  sendBtn: { width: 36, height: 36, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
});
