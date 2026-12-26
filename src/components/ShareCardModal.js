import React, { useRef, useState } from 'react';
import { View, Text, Image, Modal, TouchableOpacity, ActivityIndicator, StyleSheet, Dimensions, Alert } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { X, Share2, Film, Star, Link2, Check } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import * as Clipboard from 'expo-clipboard';
import ViewShot from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { buildContentLink } from '../services/deepLinking';

// Cinewood's main growth loop: a good-looking, on-brand image people
// actually want to post to their Instagram/WhatsApp Story, with the
// Cinewood wordmark baked in so anyone who sees it knows where it's from.
//
// Two variants:
//   'rating' — "I rated {title} 9/10" — pass `content` + `stars`.
//   'topTen' — "My Top 10 of {year}" — pass `items` (up to 10, highest
//              rated first) + `year`.
//
// Captured at native Story resolution (1080x1920, 9:16) regardless of the
// on-screen preview size, via react-native-view-shot's `result: 'tmpfile'`
// + explicit width/height, then handed to the OS share sheet — that's the
// same sheet WhatsApp/Instagram's own "Share" buttons use, so "post to my
// Story" is one of the options without any Instagram-specific API work.
//
// REQUIRES (not in this app yet — install before this will run):
//   npx expo install react-native-view-shot expo-sharing
// This is a native module, so it needs a fresh dev/preview build after
// installing — it will not work by just reloading JS in an existing build.

const { width: SCREEN_W } = Dimensions.get('window');
const CARD_W = 1080;
const CARD_H = 1920;
const PREVIEW_W = Math.min(SCREEN_W * 0.78, 320);
const PREVIEW_SCALE = PREVIEW_W / CARD_W;
const PREVIEW_H = CARD_H * PREVIEW_SCALE;

function Poster({ uri, style }) {
  const colors = useThemeColors();
  if (!uri) {
    return (
      <View style={[style, { backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }]}>
        <Film size={48} color={colors.textSecondary} />
      </View>
    );
  }
  return <Image source={{ uri }} style={style} resizeMode="cover" />;
}

function Wordmark({ size = 44 }) {
  return (
    <Text style={{ fontFamily: 'Fredoka-SemiBold', fontSize: size, color: '#FDF6EC' }}>
      Cine<Text style={{ color: '#FF6B4A' }}>wood</Text>
    </Text>
  );
}

// The actual pixels that get captured — rendered at full 1080x1920, then
// visually shrunk to preview size with a `transform: scale`, so what you
// see on screen is a true WYSIWYG preview of the captured image.
function RatingCardFace({ content, stars, userName }) {
  return (
    <View style={cardStyles.face}>
      <Poster uri={content?.thumbnailUrl} style={cardStyles.bgPoster} />
      <LinearGradient
        colors={['rgba(20,10,18,0.15)', 'rgba(20,10,18,0.55)', 'rgba(20,10,18,0.96)']}
        locations={[0, 0.55, 1]}
        style={StyleSheet.absoluteFill}
      />
      <View style={cardStyles.topRow}>
        <Wordmark />
      </View>
      <View style={cardStyles.ratingBottom}>
        <View style={cardStyles.starRow}>
          <Star size={40} color="#FF6B4A" fill="#FF6B4A" />
          <Text style={cardStyles.starScore}>{stars}<Text style={cardStyles.starDenom}>/10</Text></Text>
        </View>
        <Text style={cardStyles.titleText} numberOfLines={2}>{content?.name}</Text>
        {userName ? <Text style={cardStyles.subText}>rated by {userName} on Cinewood</Text> : null}
      </View>
    </View>
  );
}

function TopTenCardFace({ items, year, userName }) {
  return (
    <View style={[cardStyles.face, { backgroundColor: '#231320' }]}>
      <View style={cardStyles.topRow}>
        <Wordmark size={38} />
      </View>
      <View style={cardStyles.topTenHeader}>
        <Text style={cardStyles.topTenTitle}>My Top {items.length} of {year}</Text>
        {userName ? <Text style={cardStyles.subText}>{userName} on Cinewood</Text> : null}
      </View>
      <View style={cardStyles.grid}>
        {items.slice(0, 10).map((item, i) => (
          <View key={item.contentId || item.id || i} style={cardStyles.gridCell}>
            <Poster uri={item.thumbnailUrl} style={cardStyles.gridPoster} />
            <View style={cardStyles.gridRank}><Text style={cardStyles.gridRankText}>{i + 1}</Text></View>
          </View>
        ))}
      </View>
    </View>
  );
}

export default function ShareCardModal({ visible, onClose, variant, content, stars, items, year, userName }) {
  const colors = useThemeColors();
  const shotRef = useRef(null);
  const [sharing, setSharing] = useState(false);
  const [copied, setCopied] = useState(false);

  const linkTargetId = variant === 'topTen' ? null : content?.id;

  const handleCopyLink = async () => {
    if (!linkTargetId) return;
    Haptics.selectionAsync();
    await Clipboard.setStringAsync(buildContentLink(linkTargetId));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleShare = async () => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      setSharing(true);
      const uri = await shotRef.current.capture();
      const canShare = await Sharing.isAvailableAsync();
      if (!canShare) {
        Alert.alert("Can't share", 'Sharing isn\'t available on this device.');
        return;
      }
      await Sharing.shareAsync(uri, {
        mimeType: 'image/png',
        dialogTitle: variant === 'topTen' ? `My Top ${items?.length || 10} of ${year}` : `I rated ${content?.name}`,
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
            <Text style={{ fontFamily: 'Fredoka-SemiBold', fontSize: 18, color: colors.text }}>
              {variant === 'topTen' ? 'Share Your Top 10' : 'Share Your Rating'}
            </Text>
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
                {variant === 'topTen' ? (
                  <TopTenCardFace items={items || []} year={year} userName={userName} />
                ) : (
                  <RatingCardFace content={content} stars={stars} userName={userName} />
                )}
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

          {linkTargetId && (
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={handleCopyLink}
              style={[styles.linkBtn, { borderColor: colors.border }]}
            >
              {copied ? <Check size={16} color={colors.success} /> : <Link2 size={16} color={colors.textSecondary} />}
              <Text style={{ color: copied ? colors.success : colors.textSecondary, ...TYPOGRAPHY.captionBold }}>
                {copied ? 'Link copied' : 'Copy link to this title'}
              </Text>
            </TouchableOpacity>
          )}

          <Text style={[styles.hint, { color: colors.textSecondary }]}>
            Opens your share sheet — pick Instagram Story, WhatsApp Status, or anywhere else.
            {linkTargetId ? ' Paste the copied link in a DM to open straight to this title (needs Cinewood installed).' : ''}
          </Text>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 20, paddingBottom: 36, paddingHorizontal: 20 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  previewWrap: { alignItems: 'center', marginBottom: 20 },
  shareBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    paddingVertical: 15, borderRadius: 16,
  },
  shareBtnText: { color: '#FFFFFF', ...TYPOGRAPHY.bodyBold },
  linkBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 11, borderRadius: 14, borderWidth: 1, marginTop: 10,
  },
  hint: { ...TYPOGRAPHY.caption, textAlign: 'center', marginTop: 10 },
});

const cardStyles = StyleSheet.create({
  face: { width: CARD_W, height: CARD_H, backgroundColor: '#0d0710' },
  bgPoster: { ...StyleSheet.absoluteFillObject },
  topRow: { position: 'absolute', top: 90, left: 0, right: 0, alignItems: 'center' },
  ratingBottom: { position: 'absolute', left: 64, right: 64, bottom: 140 },
  starRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  starScore: { fontFamily: 'Fredoka-SemiBold', fontSize: 96, color: '#FDF6EC' },
  starDenom: { fontFamily: 'Fredoka-SemiBold', fontSize: 40, color: 'rgba(253,246,236,0.7)' },
  titleText: { fontFamily: 'Fredoka-SemiBold', fontSize: 52, color: '#FDF6EC', marginTop: 20, lineHeight: 58 },
  subText: { fontFamily: 'Nunito', fontSize: 28, color: 'rgba(253,246,236,0.75)', marginTop: 16 },
  topTenHeader: { marginTop: 220, marginLeft: 64, marginBottom: 40 },
  topTenTitle: { fontFamily: 'Fredoka-SemiBold', fontSize: 60, color: '#FDF6EC' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 48, gap: 16, justifyContent: 'center' },
  gridCell: { width: (CARD_W - 96 - 16 * 4) / 5, height: ((CARD_W - 96 - 16 * 4) / 5) * 1.5, borderRadius: 12, overflow: 'hidden' },
  gridPoster: { width: '100%', height: '100%' },
  gridRank: {
    position: 'absolute', top: 6, left: 6, width: 28, height: 28, borderRadius: 14,
    backgroundColor: 'rgba(13,7,16,0.85)', alignItems: 'center', justifyContent: 'center',
  },
  gridRankText: { color: '#FDF6EC', ...TYPOGRAPHY.captionBold },
});
