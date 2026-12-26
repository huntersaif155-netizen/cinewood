import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, Modal, TouchableOpacity, Share, Alert, ActivityIndicator,
  StyleSheet, Dimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import ViewShot from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import QRCode from 'react-native-qrcode-svg';
import { X, Share2, Copy, Check, Image as ImageIcon } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import * as Clipboard from 'expo-clipboard';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { getReferralLink } from '../config/referral';

// Two ways to invite someone, both from the same modal:
//   1. "Share Banner" — a branded, on-brand image (same 1080x1920 Story
//      format as ShareCardModal's rating/Top 10 cards) with the QR baked
//      in. Best for WhatsApp Status / Instagram Story, or just dropping a
//      nice-looking image into a chat.
//   2. "Share Link" / "Copy Link" — the plain clickable link via the
//      native share sheet, for a normal WhatsApp/SMS message.
//
// The link itself comes from the same Firestore doc (appConfig/update →
// apkUrl) that already powers the "new update available" dialog and the
// links you send out over email — see src/config/referral.js. Fetched
// fresh each time this modal opens so it always points at whatever build
// is currently active.
//
// REQUIRES: npx expo install react-native-qrcode-svg expo-clipboard
// (react-native-view-shot / expo-sharing are already in this app.)

const { width: SCREEN_W } = Dimensions.get('window');
const CARD_W = 1080;
const CARD_H = 1920;
const PREVIEW_W = Math.min(SCREEN_W * 0.6, 240);
const PREVIEW_SCALE = PREVIEW_W / CARD_W;
const PREVIEW_H = CARD_H * PREVIEW_SCALE;

function Wordmark({ size = 46 }) {
  return (
    <Text style={{ fontFamily: 'Fredoka-SemiBold', fontSize: size, color: '#FDF6EC' }}>
      Cine<Text style={{ color: '#FF6B4A' }}>wood</Text>
    </Text>
  );
}

function InviteBannerFace({ link, name }) {
  return (
    <View style={bannerStyles.face}>
      <LinearGradient
        colors={['#2b1730', '#231320', '#150a17']}
        style={StyleSheet.absoluteFill}
      />
      <View style={bannerStyles.topRow}>
        <Wordmark />
      </View>

      <View style={bannerStyles.middle}>
        <Text style={bannerStyles.tagline}>Join me on Cinewood</Text>
        <Text style={bannerStyles.subtext}>
          Rate movies & shows, build watchlists, and see what your friends are watching.
        </Text>

        <View style={bannerStyles.qrBox}>
          {link ? <QRCode value={link} size={420} color="#150a17" backgroundColor="#FFFFFF" /> : null}
        </View>

        <Text style={bannerStyles.scanHint}>Scan to install</Text>
      </View>

      <View style={bannerStyles.bottomRow}>
        {name ? <Text style={bannerStyles.invitedBy}>Invited by {name}</Text> : null}
      </View>
    </View>
  );
}

export default function InviteFriendsModal({ visible, onClose, username, name }) {
  const colors = useThemeColors();
  const shotRef = useRef(null);
  const [link, setLink] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [sharingBanner, setSharingBanner] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setLink(null);
    setLoadError(false);
    getReferralLink(username)
      .then(setLink)
      .catch(() => setLoadError(true));
  }, [visible, username]);

  const handleShareLink = async () => {
    if (!link) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await Share.share({
        message: `Join me on Cinewood! Rate movies & shows, build watchlists, and see what your friends are watching: ${link}`,
      });
    } catch (err) {
      Alert.alert('Could not share', err.message);
    }
  };

  const handleShareBanner = async () => {
    if (!link) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      setSharingBanner(true);
      const uri = await shotRef.current.capture();
      const canShare = await Sharing.isAvailableAsync();
      if (!canShare) {
        Alert.alert("Can't share", 'Sharing isn\'t available on this device.');
        return;
      }
      await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Join me on Cinewood' });
    } catch (err) {
      Alert.alert('Could not share', err.message || 'Something went wrong generating the image.');
    } finally {
      setSharingBanner(false);
    }
  };

  const handleCopy = async () => {
    if (!link) return;
    Haptics.selectionAsync();
    await Clipboard.setStringAsync(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' }}>
        <View style={{
          backgroundColor: colors.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24,
          paddingTop: 20, paddingBottom: 36, paddingHorizontal: 24,
        }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <Text style={{ fontFamily: 'Fredoka-SemiBold', fontSize: 18, color: colors.text }}>
              Invite Friends
            </Text>
            <TouchableOpacity onPress={onClose} hitSlop={12}>
              <X size={22} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <View style={{ alignItems: 'center', marginBottom: 20 }}>
            {loadError ? (
              <View style={{ width: PREVIEW_W, height: PREVIEW_H, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface }}>
                <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, textAlign: 'center', paddingHorizontal: 16 }}>
                  Couldn't load the invite link. Try again in a moment.
                </Text>
              </View>
            ) : !link ? (
              <View style={{ width: PREVIEW_W, height: PREVIEW_H, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface }}>
                <ActivityIndicator color={colors.primary} />
              </View>
            ) : (
              <View style={{ width: PREVIEW_W, height: PREVIEW_H, borderRadius: 20, overflow: 'hidden' }}>
                <ViewShot
                  ref={shotRef}
                  options={{ format: 'png', quality: 1, result: 'tmpfile', width: CARD_W, height: CARD_H }}
                  style={{ width: CARD_W, height: CARD_H, transform: [{ scale: PREVIEW_SCALE }], transformOrigin: 'top left' }}
                >
                  <InviteBannerFace link={link} name={name} />
                </ViewShot>
              </View>
            )}
          </View>

          <TouchableOpacity
            activeOpacity={0.9}
            disabled={!link || sharingBanner}
            onPress={handleShareBanner}
            style={{
              flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
              backgroundColor: colors.primary, paddingVertical: 15, borderRadius: 16, marginBottom: 10,
              opacity: !link || sharingBanner ? 0.6 : 1,
            }}
          >
            {sharingBanner ? <ActivityIndicator color="#FFFFFF" /> : (
              <>
                <ImageIcon size={18} color="#FFFFFF" />
                <Text style={{ ...TYPOGRAPHY.bodyBold, color: '#FFFFFF' }}>Share Banner</Text>
              </>
            )}
          </TouchableOpacity>

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              activeOpacity={0.9}
              disabled={!link}
              onPress={handleShareLink}
              style={{
                flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
                borderWidth: 1.5, borderColor: colors.border, paddingVertical: 13, borderRadius: 16,
                opacity: !link ? 0.6 : 1,
              }}
            >
              <Share2 size={16} color={colors.text} />
              <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.text }}>Share Link</Text>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.9}
              disabled={!link}
              onPress={handleCopy}
              style={{
                flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
                borderWidth: 1.5, borderColor: colors.border, paddingVertical: 13, borderRadius: 16,
                opacity: !link ? 0.6 : 1,
              }}
            >
              {copied ? <Check size={15} color={colors.text} /> : <Copy size={15} color={colors.text} />}
              <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.text }}>
                {copied ? 'Copied!' : 'Copy Link'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const bannerStyles = StyleSheet.create({
  face: { width: CARD_W, height: CARD_H, backgroundColor: '#150a17' },
  topRow: { position: 'absolute', top: 90, left: 0, right: 0, alignItems: 'center' },
  middle: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 90 },
  tagline: { fontFamily: 'Fredoka-SemiBold', fontSize: 64, color: '#FDF6EC', textAlign: 'center', lineHeight: 70 },
  subtext: { fontFamily: 'Nunito', fontSize: 30, color: 'rgba(253,246,236,0.7)', textAlign: 'center', marginTop: 20, lineHeight: 40 },
  qrBox: { backgroundColor: '#FFFFFF', borderRadius: 28, padding: 36, marginTop: 64 },
  scanHint: { fontFamily: 'Nunito-Bold', fontSize: 26, color: 'rgba(253,246,236,0.85)', marginTop: 24 },
  bottomRow: { position: 'absolute', bottom: 100, left: 0, right: 0, alignItems: 'center' },
  invitedBy: { fontFamily: 'Nunito', fontSize: 28, color: 'rgba(253,246,236,0.75)' },
});
