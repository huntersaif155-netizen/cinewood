import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, Modal, TouchableOpacity, ActivityIndicator, StyleSheet, Dimensions, Alert, FlatList, Image,
} from 'react-native';
import { X, Share2, Trophy, Clock, Film, Users, User, Check, Image as ImageIcon, ChevronLeft } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import ViewShot from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { auth } from '../services/firebase';
import { getUserChatsOnce, sendWrappedMessage } from '../services/db';

const { width: SCREEN_W } = Dimensions.get('window');
const CARD_W = 1080;
const CARD_H = 1920;
const PREVIEW_W = Math.min(SCREEN_W * 0.7, 300);
const PREVIEW_SCALE = PREVIEW_W / CARD_W;
const PREVIEW_H = CARD_H * PREVIEW_SCALE;

function Wordmark({ size = 40 }) {
  return (
    <Text style={{ fontFamily: 'Fredoka-SemiBold', fontSize: size, color: '#FDF6EC' }}>
      Cine<Text style={{ color: '#FF6B4A' }}>wood</Text>
    </Text>
  );
}

function WrappedCardFace({ data, userName }) {
  return (
    <View style={cardStyles.face}>
      <View style={cardStyles.topRow}><Wordmark /></View>

      <View style={cardStyles.center}>
        <Text style={cardStyles.periodText}>{data.label?.toUpperCase()}</Text>
        <Text style={cardStyles.nameText}>{userName}'s Wrapped</Text>

        <View style={cardStyles.statRow}>
          <Film size={40} color="#FF6B4A" />
          <Text style={cardStyles.statValue}>{data.totalRatings}</Text>
          <Text style={cardStyles.statLabel}>titles rated</Text>
        </View>
        <View style={cardStyles.statRow}>
          <Clock size={40} color="#FF6B4A" />
          <Text style={cardStyles.statValue}>{data.hoursWatched}</Text>
          <Text style={cardStyles.statLabel}>hours watched</Text>
        </View>
        {data.topGenres?.[0] && (
          <View style={cardStyles.statRow}>
            <Trophy size={40} color="#FF6B4A" />
            <Text style={cardStyles.statValue}>{data.topGenres[0]}</Text>
            <Text style={cardStyles.statLabel}>top genre</Text>
          </View>
        )}
        {data.topRated?.content?.name && (
          <View style={cardStyles.topPick}>
            <Text style={cardStyles.topPickLabel}>HIGHEST RATED</Text>
            <Text style={cardStyles.topPickName} numberOfLines={2}>{data.topRated.content.name}</Text>
            <Text style={cardStyles.topPickStars}>{data.topRated.stars}/10</Text>
          </View>
        )}
      </View>
    </View>
  );
}

function chatDisplayName(chat, currentUid) {
  if (chat.type === 'group') return chat.groupName || 'Group chat';
  const otherId = (chat.memberIds || []).find((id) => id !== currentUid);
  return chat.members?.[otherId]?.name || 'Someone';
}

function chatDisplayPhoto(chat, currentUid) {
  if (chat.type === 'group') return null;
  const otherId = (chat.memberIds || []).find((id) => id !== currentUid);
  return chat.members?.[otherId]?.photoURL || null;
}

// Wrapped's Share sheet — primary flow is native to Cinewood: pick a chat
// or group and drop an interactive Wrapped card straight into it (see
// sendWrappedMessage in db.js + WrappedChatCard for the receiving side).
// The original image-export flow (capture a 1080x1920 PNG, hand it to the
// OS share sheet for Instagram/WhatsApp Story) is kept as a secondary
// "Share image" option rather than removed.
export default function WrappedShareModal({ visible, onClose, data, userName, period, refDate }) {
  const colors = useThemeColors();
  const currentUser = auth.currentUser;
  const shotRef = useRef(null);
  const [mode, setMode] = useState('chat'); // 'chat' | 'image'
  const [chats, setChats] = useState([]);
  const [loadingChats, setLoadingChats] = useState(true);
  const [sendingId, setSendingId] = useState(null);
  const [sentId, setSentId] = useState(null);
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    if (!visible || !currentUser) return;
    let cancelled = false;
    setMode('chat');
    setSentId(null);
    setLoadingChats(true);
    getUserChatsOnce(currentUser.uid)
      .then((list) => {
        if (cancelled) return;
        const sorted = [...list].sort((a, b) => (b.updatedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || 0));
        setChats(sorted);
      })
      .finally(() => { if (!cancelled) setLoadingChats(false); });
    return () => { cancelled = true; };
  }, [visible, currentUser?.uid]);

  if (!data || data.isEmpty) return null;

  const handleSendToChat = async (chat) => {
    if (!currentUser || sendingId) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setSendingId(chat.id);
    try {
      await sendWrappedMessage(chat.id, {
        senderId: currentUser.uid,
        senderName: currentUser.displayName || 'Someone',
        senderPhotoURL: currentUser.photoURL || null,
        wrapped: {
          ownerId: currentUser.uid,
          ownerName: userName || currentUser.displayName || 'Someone',
          period,
          refDate: refDate.toISOString(),
          label: data.label,
          totalRatings: data.totalRatings,
          hoursWatched: data.hoursWatched,
        },
      });
      setSentId(chat.id);
      setTimeout(() => { setSentId(null); onClose(); }, 900);
    } catch (err) {
      Alert.alert('Could not share', err.message || 'Something went wrong sending your Wrapped.');
    } finally {
      setSendingId(null);
    }
  };

  const handleShareImage = async () => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      setSharing(true);
      const uri = await shotRef.current.capture();
      const canShare = await Sharing.isAvailableAsync();
      if (!canShare) {
        Alert.alert("Can't share", "Sharing isn't available on this device.");
        return;
      }
      await Sharing.shareAsync(uri, {
        mimeType: 'image/png',
        dialogTitle: `My ${data?.label} Wrapped on Cinewood`,
      });
    } catch (err) {
      Alert.alert('Could not share', err.message || 'Something went wrong generating the image.');
    } finally {
      setSharing(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: colors.bg }]}>
          <View style={styles.header}>
            {mode === 'image' ? (
              <TouchableOpacity onPress={() => setMode('chat')} hitSlop={12} style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                <ChevronLeft size={20} color={colors.text} />
                <Text style={{ fontFamily: 'Fredoka-SemiBold', fontSize: 18, color: colors.text }}>Share image</Text>
              </TouchableOpacity>
            ) : (
              <Text style={{ fontFamily: 'Fredoka-SemiBold', fontSize: 18, color: colors.text }}>Share Your Wrapped</Text>
            )}
            <TouchableOpacity onPress={onClose} hitSlop={12}>
              <X size={22} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {mode === 'chat' ? (
            <>
              {loadingChats ? (
                <View style={{ paddingVertical: 32, alignItems: 'center' }}>
                  <ActivityIndicator color={colors.primary} />
                </View>
              ) : chats.length === 0 ? (
                <View style={{ paddingVertical: 24, alignItems: 'center' }}>
                  <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, textAlign: 'center' }}>
                    No chats yet — start one from the Chats tab first.
                  </Text>
                </View>
              ) : (
                <FlatList
                  data={chats}
                  keyExtractor={(c) => c.id}
                  style={{ maxHeight: 320 }}
                  ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: colors.border, marginLeft: 58 }} />}
                  renderItem={({ item }) => {
                    const name = chatDisplayName(item, currentUser?.uid);
                    const photo = chatDisplayPhoto(item, currentUser?.uid);
                    const isSending = sendingId === item.id;
                    const isSent = sentId === item.id;
                    return (
                      <TouchableOpacity
                        activeOpacity={0.7}
                        disabled={isSending || !!sentId}
                        onPress={() => handleSendToChat(item)}
                        style={styles.chatRow}
                      >
                        <View style={[styles.avatar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                          {photo ? (
                            <Image source={{ uri: photo }} style={styles.avatarImg} />
                          ) : item.type === 'group' ? (
                            <Users size={18} color={colors.textSecondary} />
                          ) : (
                            <User size={18} color={colors.textSecondary} />
                          )}
                        </View>
                        <Text style={{ flex: 1, ...TYPOGRAPHY.bodySmallBold, color: colors.text }} numberOfLines={1}>
                          {name}
                        </Text>
                        {isSending ? (
                          <ActivityIndicator size="small" color={colors.primary} />
                        ) : isSent ? (
                          <Check size={18} color={colors.success} />
                        ) : null}
                      </TouchableOpacity>
                    );
                  }}
                />
              )}

              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => setMode('image')}
                style={[styles.imageOptionBtn, { borderColor: colors.border }]}
              >
                <ImageIcon size={16} color={colors.textSecondary} />
                <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.captionBold }}>Share as image instead</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <View style={styles.previewWrap}>
                <View style={{ width: PREVIEW_W, height: PREVIEW_H, borderRadius: 20, overflow: 'hidden' }}>
                  <ViewShot
                    ref={shotRef}
                    options={{ format: 'png', quality: 1, result: 'tmpfile', width: CARD_W, height: CARD_H }}
                    style={{ width: CARD_W, height: CARD_H, transform: [{ scale: PREVIEW_SCALE }], transformOrigin: 'top left' }}
                  >
                    <WrappedCardFace data={data} userName={userName} />
                  </ViewShot>
                </View>
              </View>

              <TouchableOpacity
                activeOpacity={0.9}
                disabled={sharing}
                onPress={handleShareImage}
                style={[styles.shareBtn, { backgroundColor: colors.primary, opacity: sharing ? 0.7 : 1 }]}
              >
                {sharing ? <ActivityIndicator color="#FFFFFF" /> : (
                  <>
                    <Share2 size={18} color="#FFFFFF" />
                    <Text style={styles.shareBtnText}>Share to Story</Text>
                  </>
                )}
              </TouchableOpacity>
              <Text style={[styles.hint, { color: colors.textSecondary }]}>
                Opens your share sheet — pick Instagram Story, WhatsApp Status, or anywhere else.
              </Text>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 20, paddingBottom: 36, paddingHorizontal: 20 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
  chatRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  avatar: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImg: { width: '100%', height: '100%' },
  imageOptionBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 12, borderRadius: 14, borderWidth: 1, marginTop: 14,
  },
  previewWrap: { alignItems: 'center', marginBottom: 20 },
  shareBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 16, paddingVertical: 14 },
  shareBtnText: { color: '#FFFFFF', ...TYPOGRAPHY.bodyBold },
  hint: { ...TYPOGRAPHY.caption, textAlign: 'center', marginTop: 10 },
});

const cardStyles = StyleSheet.create({
  face: { width: CARD_W, height: CARD_H, backgroundColor: '#0d0710', alignItems: 'center' },
  topRow: { position: 'absolute', top: 90, left: 0, right: 0, alignItems: 'center' },
  center: { position: 'absolute', top: CARD_H * 0.22, left: 64, right: 64, alignItems: 'center' },
  periodText: { fontFamily: 'Nunito-Bold', fontSize: 26, color: '#FF6B4A', letterSpacing: 3 },
  nameText: { fontFamily: 'Fredoka-SemiBold', fontSize: 54, color: '#FDF6EC', textAlign: 'center', marginTop: 12, marginBottom: 56 },
  statRow: { flexDirection: 'row', alignItems: 'center', gap: 20, marginBottom: 36 },
  statValue: { fontFamily: 'Fredoka-SemiBold', fontSize: 42, color: '#FDF6EC' },
  statLabel: { fontFamily: 'Nunito', fontSize: 26, color: 'rgba(253,246,236,0.6)' },
  topPick: {
    marginTop: 40, borderRadius: 20, borderWidth: 2, borderColor: 'rgba(253,246,236,0.15)',
    paddingVertical: 24, paddingHorizontal: 28, backgroundColor: 'rgba(253,246,236,0.06)', alignItems: 'center', width: '100%',
  },
  topPickLabel: { ...TYPOGRAPHY.title, color: 'rgba(253,246,236,0.55)', letterSpacing: 2, marginBottom: 8 },
  topPickName: { fontFamily: 'Fredoka-SemiBold', fontSize: 30, color: '#FDF6EC', textAlign: 'center' },
  topPickStars: { fontFamily: 'Nunito-Bold', fontSize: 24, color: '#FF6B4A', marginTop: 10 },
});
