import React, { useRef, useState } from 'react';
import { View, Text, Modal, TouchableOpacity, ActivityIndicator, StyleSheet, Dimensions, Alert } from 'react-native';
import { X, Share2 } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import ViewShot from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import BadgeMedallion from './BadgeMedallion';

// Same capture pattern as ShareCardModal (Story-resolution 1080x1920,
// react-native-view-shot → expo-sharing → the OS share sheet, which is
// what gives you WhatsApp/Instagram Story/etc without any per-platform
// integration work). See ShareCardModal.js for the fuller explanation.

const { width: SCREEN_W } = Dimensions.get('window');
const CARD_W = 1080;
const CARD_H = 1920;
const PREVIEW_W = Math.min(SCREEN_W * 0.7, 300);
const PREVIEW_SCALE = PREVIEW_W / CARD_W;
const PREVIEW_H = CARD_H * PREVIEW_SCALE;

const RARITY_LABEL = { common: 'Common', rare: 'Rare', epic: 'Epic', legendary: 'Legendary' };

function Wordmark({ size = 40 }) {
  return (
    <Text style={{ fontFamily: 'Fredoka-SemiBold', fontSize: size, color: '#FDF6EC' }}>
      Cine<Text style={{ color: '#FF6B4A' }}>wood</Text>
    </Text>
  );
}

function BadgeCardFace({ badge, userName }) {
  return (
    <View style={cardStyles.face}>
      <View style={cardStyles.topRow}><Wordmark /></View>

      <View style={cardStyles.center}>
        <BadgeMedallion badge={{ ...badge, unlocked: true, progress: 1 }} size="xl" showLabel={false} />
      </View>

      <View style={cardStyles.bottom}>
        <Text style={cardStyles.rarityText}>{RARITY_LABEL[badge.rarity] || 'Common'} Badge</Text>
        <Text style={cardStyles.nameText} numberOfLines={2}>{badge.name}</Text>
        {userName ? <Text style={cardStyles.subText}>{userName} unlocked this on Cinewood</Text> : null}
        <View style={cardStyles.howToBox}>
          <Text style={cardStyles.howToLabel}>HOW TO GET IT</Text>
          <Text style={cardStyles.howToText}>{badge.description}</Text>
        </View>
      </View>
    </View>
  );
}

export default function BadgeShareModal({ visible, onClose, badge, userName }) {
  const colors = useThemeColors();
  const shotRef = useRef(null);
  const [sharing, setSharing] = useState(false);

  const handleShare = async () => {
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
        dialogTitle: `I unlocked ${badge?.name} on Cinewood`,
      });
    } catch (err) {
      Alert.alert('Could not share', err.message || 'Something went wrong generating the image.');
    } finally {
      setSharing(false);
    }
  };

  if (!badge) return null;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: colors.bg }]}>
          <View style={styles.header}>
            <Text style={{ fontFamily: 'Fredoka-SemiBold', fontSize: 18, color: colors.text }}>Share Your Badge</Text>
            <TouchableOpacity onPress={onClose} hitSlop={12}>
              <X size={22} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <View style={styles.previewWrap}>
            <View style={{ width: PREVIEW_W, height: PREVIEW_H, borderRadius: 20, overflow: 'hidden' }}>
              <ViewShot
                ref={shotRef}
                options={{ format: 'png', quality: 1, result: 'tmpfile', width: CARD_W, height: CARD_H }}
                style={{ width: CARD_W, height: CARD_H, transform: [{ scale: PREVIEW_SCALE }], transformOrigin: 'top left' }}
              >
                <BadgeCardFace badge={badge} userName={userName} />
              </ViewShot>
            </View>
          </View>

          <TouchableOpacity
            activeOpacity={0.9}
            disabled={sharing}
            onPress={handleShare}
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
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 20, paddingBottom: 36, paddingHorizontal: 20 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
  previewWrap: { alignItems: 'center', marginBottom: 20 },
  shareBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 16, paddingVertical: 14 },
  shareBtnText: { color: '#FFFFFF', ...TYPOGRAPHY.bodyBold },
  hint: { ...TYPOGRAPHY.caption, textAlign: 'center', marginTop: 10 },
});

const cardStyles = StyleSheet.create({
  face: { width: CARD_W, height: CARD_H, backgroundColor: '#0d0710', alignItems: 'center' },
  topRow: { position: 'absolute', top: 90, left: 0, right: 0, alignItems: 'center' },
  center: { position: 'absolute', top: CARD_H * 0.28, left: 0, right: 0, alignItems: 'center' },
  bottom: { position: 'absolute', left: 64, right: 64, bottom: 160, alignItems: 'center' },
  rarityText: { fontFamily: 'Nunito-Bold', fontSize: 26, color: '#FF6B4A', letterSpacing: 2, textTransform: 'uppercase' },
  nameText: { fontFamily: 'Fredoka-SemiBold', fontSize: 62, color: '#FDF6EC', textAlign: 'center', marginTop: 14, lineHeight: 68 },
  subText: { fontFamily: 'Nunito', fontSize: 28, color: 'rgba(253,246,236,0.75)', marginTop: 18, textAlign: 'center' },
  howToBox: {
    marginTop: 48, borderRadius: 20, borderWidth: 2, borderColor: 'rgba(253,246,236,0.15)',
    paddingVertical: 24, paddingHorizontal: 28, backgroundColor: 'rgba(253,246,236,0.06)',
  },
  howToLabel: { fontFamily: 'Nunito-Bold', fontSize: 20, color: 'rgba(253,246,236,0.55)', letterSpacing: 2, marginBottom: 8, textAlign: 'center' },
  howToText: { fontFamily: 'Nunito', fontSize: 26, color: '#FDF6EC', textAlign: 'center', lineHeight: 34 },
});
