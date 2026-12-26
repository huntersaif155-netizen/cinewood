import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, Image, TouchableOpacity, StyleSheet, Modal, ActivityIndicator, Animated,
} from 'react-native';
import { Film, Star, ExternalLink } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import RateModal from './RateModal';
import RateChoiceModal from './RateChoiceModal';
import SeasonRatingModal from './SeasonRatingModal';
import RadialActionWheel from './RadialActionWheel';
import { MorphSource } from './CardMorph';
import {
  getRatingsForContent, addRating, editRating, logActivity, postSystemMessage, toggleMessageReaction, getContentById,
} from '../services/db';
import { getTMDbSeasonInfo } from '../services/tmdb';
import {
  buildSeasonMeta, mergeSeasonRating, ratedSeasonNumbers, isPartialRating, formatSeasonLabel,
} from '../services/seasonRatings';
// Duels challenge detection, third independent rating-submission path
// (rating directly off a content card shared in chat), see
// CfinderResultCard.js's identical import comment for why this needs its
// own trigger rather than relying on ContentDetailScreen's.
import { evaluateDuelCandidates } from '../services/duelsApi';

const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🔥'];
const CARD_WIDTH = 260;
const DOUBLE_TAP_WINDOW = 260; // ms between taps to count as a double-tap
const SINGLE_TAP_DELAY = 260; // how long a single tap waits before opening the wheel, to leave room for a second tap

// Remembers the last emoji any card's double-tap used, for this app session
// only (not persisted), same idea as Instagram defaulting a double-tap to
// your last reaction rather than always the same one.
let lastUsedEmojiGlobal = '👍';

// The card dropped into a chat when someone attaches a title, poster with a
// rounded mask, genre + everyone's rating in this chat. Tap opens a GTA-style
// radial wheel to Open or Rate; double-tap drops an instant reaction;
// long-press opens the full emoji picker.
export default function ChatContentCard({
  message, currentUser, chatId, memberIds, memberNames, navigation, refreshSignal,
}) {
  const colors = useThemeColors();
  const card = message.contentCard || {};
  const [ratings, setRatings] = useState([]);
  const [loadingRatings, setLoadingRatings] = useState(true);
  const [wheelVisible, setWheelVisible] = useState(false);
  const [rateVisible, setRateVisible] = useState(false);
  const [rateChoiceVisible, setRateChoiceVisible] = useState(false);
  const [seasonModalVisible, setSeasonModalVisible] = useState(false);
  const [seasonCheckBusy, setSeasonCheckBusy] = useState(false);
  const [realSeasons, setRealSeasons] = useState(null);
  const [avgEpisodeMinutes, setAvgEpisodeMinutes] = useState(42);
  const [reactPickerVisible, setReactPickerVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [burstEmoji, setBurstEmoji] = useState(null);

  const fadeAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(0.85)).current;
  const burstAnim = useRef(new Animated.Value(0)).current;
  const lastTapRef = useRef(0);
  const tapTimerRef = useRef(null);
  // Card-morph launcher, captured from MorphSource's render prop below so the
  // radial wheel's "Open" (which fires outside the card's own render) can use it.
  const morphOpenRef = useRef(null);

  // Pop the card in when it first lands in the chat, instead of it just
  // appearing, matches the playful entrance already used for search results.
  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 260, useNativeDriver: true }),
      Animated.spring(scaleAnim, { toValue: 1, useNativeDriver: true, speed: 22, bounciness: 9 }),
    ]).start();
  }, []);

  useEffect(() => {
    let cancelled = false;
    getRatingsForContent(card.contentId).then((r) => {
      if (!cancelled) {
        setRatings(r);
        setLoadingRatings(false);
      }
    });
    return () => { cancelled = true; };
    // Re-pull whenever a new message lands in the chat (e.g. a "rated" system
    // message), so the badges on the card stay current without a full re-mount.
  }, [card.contentId, refreshSignal]);

  useEffect(() => () => clearTimeout(tapTimerRef.current), []);

  const overallAvg = ratings.length
    ? (ratings.reduce((s, r) => s + r.stars, 0) / ratings.length).toFixed(1)
    : null;
  const myRating = ratings.find((r) => r.userId === currentUser.uid);
  const otherChatRatings = (memberIds || [])
    .filter((id) => id !== currentUser.uid)
    .map((id) => ({ id, name: memberNames?.[id] || 'Someone', rating: ratings.find((r) => r.userId === id) }))
    .filter((entry) => entry.rating);

  const reactions = message.reactions || {};
  const reactionEntries = Object.entries(reactions); // [uid, emoji][]
  const myReaction = reactions[currentUser.uid];

  const openWheel = () => { Haptics.selectionAsync(); setWheelVisible(true); };
  const openReactPicker = () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); setReactPickerVisible(true); };

  const playBurst = (emoji) => {
    setBurstEmoji(emoji);
    burstAnim.setValue(0);
    Animated.sequence([
      Animated.spring(burstAnim, { toValue: 1, useNativeDriver: true, speed: 14, bounciness: 12 }),
      Animated.timing(burstAnim, { toValue: 0, duration: 300, delay: 250, useNativeDriver: true }),
    ]).start(() => setBurstEmoji(null));
  };

  const handleQuickReact = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    playBurst(lastUsedEmojiGlobal);
    toggleMessageReaction(chatId, message.id, currentUser.uid, lastUsedEmojiGlobal);
  };

  // Single tap opens the wheel, but only after waiting to see if a second
  // tap arrives, the standard double-tap-to-react tradeoff (same delay
  // Instagram uses for double-tap-to-like).
  const handleTap = () => {
    const now = Date.now();
    if (now - lastTapRef.current < DOUBLE_TAP_WINDOW) {
      clearTimeout(tapTimerRef.current);
      lastTapRef.current = 0;
      handleQuickReact();
    } else {
      lastTapRef.current = now;
      tapTimerRef.current = setTimeout(openWheel, SINGLE_TAP_DELAY);
    }
  };

  const handleWheelSelect = (key) => {
    if (key === 'open') {
      const openMorph = morphOpenRef.current;
      const go = () => navigation.navigate('ContentDetail', { contentId: card.contentId, morph: !!openMorph });
      // The wheel is a native Modal that's still fading out right now, it
      // would hide the start of the morph, so give it a beat to clear.
      if (openMorph) setTimeout(() => openMorph(() => go), 140);
      else go();
    } else if (key === 'rate') {
      openRateFlow();
    }
  };

  // A quick chat action doesn't have this title's season list on hand the
  // way ContentDetailScreen does (card here is just the lightweight
  // shared-message preview, name/poster/year, nothing about seasons), so
  // whether to offer the per-season choice at all means checking first:
  // one content-doc read for mediaType, then, only for a TV show, one
  // TMDb call for the season list. Skipped entirely for a movie, which is
  // the common case and stays exactly as fast as before.
  // A quick chat action doesn't have this title's season list on hand the
  // way ContentDetailScreen does (card here is just the lightweight
  // shared-message preview, name/poster/year, nothing about seasons), so
  // this always needs: one content-doc read (for tmdbId), then one
  // lightweight TMDb call for the season list. Not gated on a stored
  // mediaType field first, that turned out to be unreliable for some
  // content docs (the actual bug behind shows silently getting the plain
  // rating with no season option), getTMDbSeasons itself safely returns
  // nothing for a real movie ID, so there's no need to pre-filter here.
  const openRateFlow = async () => {
    setSeasonCheckBusy(true);
    try {
      const contentDoc = await getContentById(card.contentId);
      if (contentDoc?.tmdbId) {
        const info = await getTMDbSeasonInfo(contentDoc.tmdbId);
        const seasons = info.seasons;
        if (seasons.length > 1) {
          setRealSeasons(seasons);
          setAvgEpisodeMinutes(info.avgEpisodeMinutes);
          if (myRating?.seasonRatings) setSeasonModalVisible(true);
          else setRateChoiceVisible(true);
          return;
        }
      }
    } catch {
      // best-effort, falls through to the normal whole-show rate below
    } finally {
      setSeasonCheckBusy(false);
    }
    setRateVisible(true);
  };

  const submitRating = async ({ stars, recommendPercent, seasonRatings }) => {
    setRateVisible(false);
    setSeasonModalVisible(false);
    setBusy(true);
    try {
      // Per-season ratings carry which seasons exist and how long each is, so
      // a show can be rated a few seasons at a time (see seasonRatings.js).
      const seasonMeta = seasonRatings && realSeasons?.length ? buildSeasonMeta(realSeasons, avgEpisodeMinutes) : null;
      let shownStars = stars;
      let seasonLabel = null;
      let stillPartial = false;
      if (myRating) {
        const saved = await editRating(card.contentId, myRating.id, {
          stars, recommendPercent,
          ...(seasonRatings ? { seasonRatings, ...(seasonMeta || {}) } : {}),
        });
        shownStars = saved?.stars ?? stars;
        if (saved?.seasonRatings) {
          const before = new Set(ratedSeasonNumbers(myRating));
          const added = ratedSeasonNumbers(saved).filter((n) => !before.has(n));
          if (added.length > 0) seasonLabel = formatSeasonLabel(added);
          stillPartial = isPartialRating(saved);
        }
      } else {
        const merged = seasonMeta
          ? mergeSeasonRating({ oldRating: null, seasonRatings, seasonRuntimes: seasonMeta.seasonRuntimes, knownSeasons: seasonMeta.knownSeasons })
          : null;
        stillPartial = merged ? isPartialRating(merged) : false;
        if (stillPartial) seasonLabel = formatSeasonLabel(ratedSeasonNumbers(merged));
        await addRating({
          contentId: card.contentId,
          userId: currentUser.uid,
          userName: currentUser.displayName || 'Someone',
          stars,
          recommendPercent,
          seasonRatings,
          ...(merged ? { knownSeasons: merged.knownSeasons, seasonRuntimes: merged.seasonRuntimes } : {}),
        });
        await logActivity({
          type: 'rated',
          userId: currentUser.uid,
          userName: currentUser.displayName || 'Someone',
          contentId: card.contentId,
          contentName: card.name,
          extra: { stars, ...(seasonLabel ? { seasonLabel } : {}) },
        });
      }
      await postSystemMessage(
        chatId,
        `${currentUser.displayName || 'Someone'} rated ${seasonLabel ? `${seasonLabel} of ` : ''}${card.name} ★${shownStars.toFixed(1)}`,
        currentUser.uid
      );
      const fresh = await getRatingsForContent(card.contentId);
      setRatings(fresh);
      if (!stillPartial) evaluateDuelCandidates(card.contentId).catch(() => {});
    } catch (err) {
      // Silent, the rating UI itself doesn't have a great place to surface
      // this, and it's rare (network blip). The card just won't update.
    } finally {
      setBusy(false);
    }
  };

  const handleReact = (emoji) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    lastUsedEmojiGlobal = emoji;
    setReactPickerVisible(false);
    toggleMessageReaction(chatId, message.id, currentUser.uid, emoji);
  };

  return (
    <Animated.View style={[styles.wrap, { opacity: fadeAnim, transform: [{ scale: scaleAnim }] }]}>
      <MorphSource
        box={{ x: 0, y: 0, w: 92, hFrac: 1 }}
        radius={22}
        boxRadius={0}
        poster={card.thumbnailUrl}
        nativeImage
        bg={colors.surface}
        borderColor={colors.border}
      >
      {(open) => {
      morphOpenRef.current = open;
      return (
      <TouchableOpacity
        style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.surface }]}
        activeOpacity={0.85}
        onPress={handleTap}
        onLongPress={openReactPicker}
        delayLongPress={320}
      >
        {card.thumbnailUrl ? (
          <Image source={{ uri: card.thumbnailUrl }} style={[styles.poster, { backgroundColor: colors.surface }]} />
        ) : (
          <View style={[styles.poster, styles.posterPlaceholder, { backgroundColor: colors.surface }]}>
            <Film size={30} color={colors.textSecondary} />
          </View>
        )}

        <View style={styles.info}>
          <Text style={[styles.title, { color: colors.text }]} numberOfLines={2}>{card.name}</Text>
          <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>
            {[card.year, ...(card.genres || []).slice(0, 2)].filter(Boolean).join(' · ')}
          </Text>

          {loadingRatings ? (
            <ActivityIndicator size="small" color={colors.primary} style={{ marginTop: 8 }} />
          ) : (
            <View style={styles.badgesRow}>
              {overallAvg && (
                <View style={[styles.badge, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
                  <Star size={11} color={colors.secondary} fill={colors.secondary} />
                  <Text style={[styles.badgeText, { color: colors.text }]}>{overallAvg}</Text>
                </View>
              )}
              {myRating && (
                <View style={[styles.badge, { backgroundColor: `${colors.primary}1F`, borderColor: `${colors.primary}4D` }]}>
                  <Text style={[styles.badgeMineText, { color: colors.primary }]}>You {myRating.stars.toFixed(1)}</Text>
                </View>
              )}
              {otherChatRatings.map((entry) => (
                <View key={entry.id} style={[styles.badge, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
                  <Text style={[styles.badgeText, { color: colors.text }]} numberOfLines={1}>
                    {entry.name.split(' ')[0]} {entry.rating.stars.toFixed(1)}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </View>

        {burstEmoji && (
          <Animated.Text
            pointerEvents="none"
            style={[
              styles.burstEmoji,
              {
                opacity: burstAnim,
                transform: [
                  { scale: burstAnim.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1.6] }) },
                ],
              },
            ]}
          >
            {burstEmoji}
          </Animated.Text>
        )}
      </TouchableOpacity>
      );
      }}
      </MorphSource>

      {reactionEntries.length > 0 && (
        <TouchableOpacity style={styles.reactionsRow} onPress={openReactPicker} activeOpacity={0.7}>
          {[...new Set(reactionEntries.map(([, emoji]) => emoji))].map((emoji) => (
            <View key={emoji} style={[styles.reactionPill, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
              <Text style={styles.reactionEmoji}>{emoji}</Text>
              <Text style={[styles.reactionCount, { color: colors.textSecondary }]}>
                {reactionEntries.filter(([, e]) => e === emoji).length}
              </Text>
            </View>
          ))}
        </TouchableOpacity>
      )}

      {/* Tap → GTA-style radial wheel: drag left for Open, right for Rate */}
      <RadialActionWheel
        visible={wheelVisible}
        title={card.name}
        options={[
          { key: 'open', label: 'Open', icon: ExternalLink },
          { key: 'rate', label: myRating ? 'Update' : 'Rate', icon: Star },
        ]}
        onSelect={handleWheelSelect}
        onClose={() => setWheelVisible(false)}
      />

      {/* Long-press → full emoji reaction picker */}
      <Modal visible={reactPickerVisible} transparent animationType="fade" onRequestClose={() => setReactPickerVisible(false)}>
        <TouchableOpacity style={styles.sheetBackdrop} activeOpacity={1} onPress={() => setReactPickerVisible(false)}>
          <View style={[styles.emojiSheet, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
            {REACTION_EMOJIS.map((emoji) => (
              <TouchableOpacity
                key={emoji}
                style={[
                  styles.emojiOption,
                  { backgroundColor: colors.bg, borderColor: colors.separator },
                  myReaction === emoji && { borderColor: colors.primary, backgroundColor: `${colors.primary}1F` },
                ]}
                onPress={() => handleReact(emoji)}
              >
                <Text style={styles.emojiOptionText}>{emoji}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>

      <RateModal
        visible={rateVisible}
        initialRating={myRating ? myRating.stars : 5.0}
        onSubmit={submitRating}
        onCancel={() => setRateVisible(false)}
      />

      <RateChoiceModal
        visible={rateChoiceVisible}
        onWholeShow={() => { setRateChoiceVisible(false); setRateVisible(true); }}
        onPerSeason={() => { setRateChoiceVisible(false); setSeasonModalVisible(true); }}
        onCancel={() => setRateChoiceVisible(false)}
      />

      <SeasonRatingModal
        visible={seasonModalVisible}
        seasons={realSeasons}
        initialSeasonRatings={myRating?.seasonRatings}
        avgEpisodeMinutes={avgEpisodeMinutes}
        newSeasonNumbers={myRating?.seasonRatings && realSeasons
          ? realSeasons.map((x) => x.season_number).filter((n) => !(String(n) in myRating.seasonRatings))
          : []}
        onSubmit={submitRating}
        onCancel={() => setSeasonModalVisible(false)}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { maxWidth: '92%', alignItems: 'center' },
  card: {
    width: CARD_WIDTH, flexDirection: 'row',
    borderRadius: 22, borderWidth: 1, overflow: 'hidden',
  },
  poster: { width: 92, height: '100%', minHeight: 140, borderTopLeftRadius: 22, borderBottomLeftRadius: 22 },
  posterPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  info: { flex: 1, padding: 16, justifyContent: 'center' },
  title: { ...TYPOGRAPHY.bodyBold },
  meta: { fontSize: 12, marginTop: 3, fontFamily: 'Nunito' },
  badgesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 8 },
  badge: {
    flexDirection: 'row', alignItems: 'center', gap: 3,
    borderRadius: 999,
    paddingHorizontal: 7, paddingVertical: 3, borderWidth: 1,
  },
  badgeText: { ...TYPOGRAPHY.overline },
  badgeMineText: { ...TYPOGRAPHY.overline },
  burstEmoji: { position: 'absolute', alignSelf: 'center', top: '30%', fontSize: 56 },
  reactionsRow: { flexDirection: 'row', gap: 4, marginTop: 6, flexWrap: 'wrap', justifyContent: 'center' },
  reactionPill: {
    flexDirection: 'row', alignItems: 'center', gap: 3,
    borderRadius: 999,
    paddingHorizontal: 7, paddingVertical: 3, borderWidth: 1,
  },
  reactionEmoji: { fontSize: 14 },
  reactionCount: { ...TYPOGRAPHY.tiny },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  emojiSheet: {
    flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 16,
    borderTopLeftRadius: 28, borderTopRightRadius: 28,
    padding: 32, borderWidth: 1,
  },
  emojiOption: {
    width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1,
  },
  emojiOptionText: { fontSize: 26 },
});