import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, Animated } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Check, Clapperboard, Heart, Sparkles } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, RADIUS, SPACING } from '../theme/tokens';
import Buttercup from './Buttercup';
import Confetti from './Confetti';
import {
  listenToGame, respondToGameInvite, submitWouldYouRatherPick,
} from '../services/db';

const CARD_WIDTH = 330;
const REVEAL_DISPLAY_MS = 2400;

// One "which would you rather rewatch" poster option. Tapping it submits the
// pick directly, there's no separate confirm step, matching how the
// Higher/Lower guess buttons work.
function PosterChoice({ title, onPress, disabled, colors, pickState }) {
  // pickState: null (idle, no one revealed yet) | 'me' | 'them' | 'both' | 'muted'
  const scale = useRef(new Animated.Value(1)).current;
  const pressIn = () => Animated.spring(scale, { toValue: 0.96, useNativeDriver: true, speed: 40 }).start();
  const pressOut = () => Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 24, bounciness: 6 }).start();

  const highlighted = pickState === 'me' || pickState === 'both';
  const borderColor = highlighted ? colors.primary : colors.border;

  return (
    <Animated.View style={[styles.posterCol, { transform: [{ scale }] }]}>
      <TouchableOpacity
        activeOpacity={0.88}
        disabled={disabled}
        onPress={onPress}
        onPressIn={pressIn}
        onPressOut={pressOut}
      >
        <View style={[styles.posterFrame, { borderColor, backgroundColor: colors.bg }]}>
          {title.posterUrl ? (
            <Image source={{ uri: title.posterUrl }} style={styles.posterImg} contentFit="cover" transition={150} />
          ) : (
            <View style={[StyleSheet.absoluteFill, styles.posterPlaceholder]}>
              <Clapperboard size={24} color={colors.textSecondary} />
            </View>
          )}
          {highlighted && (
            <View style={[styles.pickCheck, { backgroundColor: colors.primary }]}>
              <Check size={13} color="#fff" />
            </View>
          )}
        </View>
        <Text style={[styles.posterName, { color: colors.text }]} numberOfLines={2}>{title.name}</Text>
        {pickState === 'them' && (
          <Text style={[styles.pickTag, { color: colors.textSecondary }]}>Their pick</Text>
        )}
        {pickState === 'both' && (
          <Text style={[styles.pickTag, { color: colors.primary }]}>You both picked this</Text>
        )}
      </TouchableOpacity>
    </Animated.View>
  );
}

export default function WouldYouRatherGameCard({ message, currentUser, chatId }) {
  const colors = useThemeColors();
  const gameId = message.gameId;
  const myUid = currentUser.uid;

  const [game, setGame] = useState(null);
  const [viewIndex, setViewIndex] = useState(null);
  const [pendingReveal, setPendingReveal] = useState(null);
  const [picking, setPicking] = useState(false);
  const shownRevealRef = useRef(-1);

  const fadeAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(0.92)).current;
  const revealScale = useRef(new Animated.Value(0.8)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 260, useNativeDriver: true }),
      Animated.spring(scaleAnim, { toValue: 1, useNativeDriver: true, speed: 22, bounciness: 8 }),
    ]).start();
  }, []);

  useEffect(() => {
    const unsub = listenToGame(chatId, gameId, setGame);
    return unsub;
  }, [chatId, gameId]);

  // Same reveal-once-per-round pattern as the other two game cards.
  useEffect(() => {
    if (!game) return;
    if (viewIndex === null) {
      const targetIndex = game.status === 'completed' ? game.totalRounds - 1 : game.currentRoundIndex;
      if (game.rounds?.[String(targetIndex)]?.revealed) shownRevealRef.current = targetIndex;
      setViewIndex(targetIndex);
      return;
    }
    const round = game.rounds?.[String(viewIndex)];
    if (round?.revealed && shownRevealRef.current !== viewIndex) {
      shownRevealRef.current = viewIndex;
      setPendingReveal({ ...round, index: viewIndex });
      revealScale.setValue(0.8);
      Animated.spring(revealScale, { toValue: 1, useNativeDriver: true, speed: 18, bounciness: 10 }).start();
      Haptics.notificationAsync(
        round.matched ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning
      );
      const t = setTimeout(() => {
        setPendingReveal(null);
        setViewIndex((idx) => Math.min(idx + 1, game.totalRounds - 1));
      }, REVEAL_DISPLAY_MS);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, viewIndex]);

  // No timeout/expiry handling here on purpose, there's no score to get
  // stuck disputing and no pressure to resolve a round early; whoever opens
  // the chat next just picks and the round resolves normally.

  if (!game || viewIndex === null) {
    return (
      <Animated.View style={[styles.wrap, { opacity: fadeAnim, transform: [{ scale: scaleAnim }] }]}>
        <View style={[styles.card, styles.centerPad, { backgroundColor: colors.surface, borderColor: colors.surface, shadowColor: colors.primary }]}>
          <ActivityIndicator color={colors.primary} />
        </View>
      </Animated.View>
    );
  }

  const otherUid = (game.players || []).find((id) => id !== myUid);
  const otherName = game.playerNames?.[otherUid] || 'Them';
  const matches = game.matches || 0;

  const handleAccept = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    respondToGameInvite(chatId, gameId, true).catch(() => {});
  };
  const handleDecline = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    respondToGameInvite(chatId, gameId, false).catch(() => {});
  };
  const handlePick = (pick) => {
    if (picking) return;
    Haptics.selectionAsync();
    setPicking(true);
    submitWouldYouRatherPick(chatId, gameId, myUid, pick)
      .catch(() => {})
      .finally(() => setPicking(false));
  };

  // ---- Pending invite ----
  if (game.status === 'pending') {
    const isInvitee = myUid !== game.createdBy;
    return (
      <Animated.View style={[styles.wrap, { opacity: fadeAnim, transform: [{ scale: scaleAnim }] }]}>
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.surface, shadowColor: colors.primary }]}>
          <View style={styles.inviteHeader}>
            <LinearGradient colors={[colors.secondary, colors.tertiary]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.inviteIcon}>
              <Sparkles size={24} color="#fff" />
            </LinearGradient>
            <View style={{ flex: 1 }}>
              <Text style={[styles.inviteTitle, { color: colors.text }]}>Would You Rather</Text>
              <Text style={[styles.inviteSubtitle, { color: colors.textSecondary }]}>
                {game.totalRounds} rounds · pick which one you'd rather rewatch
              </Text>
            </View>
          </View>
          {isInvitee ? (
            <View style={styles.actions}>
              <TouchableOpacity style={[styles.declineBtn, { borderColor: colors.border }]} onPress={handleDecline} activeOpacity={0.8}>
                <Text style={[styles.declineBtnText, { color: colors.textSecondary }]}>Decline</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleAccept} activeOpacity={0.85} style={{ flex: 1 }}>
                <LinearGradient colors={[colors.secondary, colors.tertiary]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.acceptBtn}>
                  <Text style={styles.acceptBtnText}>Play</Text>
                </LinearGradient>
              </TouchableOpacity>
            </View>
          ) : (
            <Text style={[styles.waitingText, { color: colors.textSecondary }]}>Waiting for {otherName} to accept…</Text>
          )}
        </View>
      </Animated.View>
    );
  }

  // ---- Declined ----
  if (game.status === 'declined') {
    return (
      <Animated.View style={[styles.wrap, { opacity: fadeAnim, transform: [{ scale: scaleAnim }] }]}>
        <View style={[styles.card, styles.centerPad, { backgroundColor: colors.surface, borderColor: colors.surface, shadowColor: colors.primary }]}>
          <Text style={[styles.declinedText, { color: colors.textSecondary }]}>{otherName} isn't up for a game right now</Text>
        </View>
      </Animated.View>
    );
  }

  // ---- Reveal beat ----
  if (pendingReveal) {
    const r = pendingReveal;
    const myPick = r.picks?.[myUid];
    const otherPick = r.picks?.[otherUid];
    const pickStateFor = (slot) => {
      const meHere = myPick === slot;
      const themHere = otherPick === slot;
      if (meHere && themHere) return 'both';
      if (meHere) return 'me';
      if (themHere) return 'them';
      return 'muted';
    };
    return (
      <Animated.View style={[styles.wrap, { opacity: fadeAnim, transform: [{ scale: scaleAnim }] }]}>
        <Animated.View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.surface, shadowColor: colors.primary, transform: [{ scale: revealScale }] }]}>
          {r.matched && <Confetti />}
          <View style={styles.headerRow}>
            <View style={[styles.roundPill, { backgroundColor: `${colors.primary}1F` }]}>
              <Text style={[styles.roundLabel, { color: colors.primary }]}>Round {r.index + 1} of {game.totalRounds}</Text>
            </View>
            <View style={[styles.resultTag, { backgroundColor: r.matched ? `${colors.success}26` : `${colors.textSecondary}20` }]}>
              {r.matched ? <Heart size={12} color={colors.success} fill={colors.success} /> : null}
              <Text style={[styles.resultTagText, { color: r.matched ? colors.success : colors.textSecondary }]}>
                {r.matched ? 'You matched!' : 'Different picks'}
              </Text>
            </View>
          </View>

          <View style={styles.postersRow}>
            <PosterChoice title={r.titleA} colors={colors} disabled pickState={pickStateFor('A')} onPress={() => {}} />
            <PosterChoice title={r.titleB} colors={colors} disabled pickState={pickStateFor('B')} onPress={() => {}} />
          </View>
        </Animated.View>
      </Animated.View>
    );
  }

  // ---- Completed ----
  if (game.status === 'completed') {
    const ratio = game.totalRounds ? matches / game.totalRounds : 0;
    const pose = ratio >= 0.8 ? 'excited' : ratio >= 0.4 ? 'happy' : 'sleepy';
    return (
      <Animated.View style={[styles.wrap, { opacity: fadeAnim, transform: [{ scale: scaleAnim }] }]}>
        <View style={[styles.card, styles.centerPad, { backgroundColor: colors.surface, borderColor: colors.surface, shadowColor: colors.primary }]}>
          {ratio >= 0.8 && <Confetti />}
          <Buttercup size={84} pose={pose} />
          <Text style={[styles.finalTitle, { color: colors.text }]}>
            {matches} of {game.totalRounds} matches
          </Text>
          <Text style={[styles.finalSubtitle, { color: colors.textSecondary }]}>
            {ratio >= 0.8 ? "You two are basically the same person 🎬" : ratio >= 0.4 ? 'Pretty solid taste overlap' : 'Very different taste, that\'s half the fun'}
          </Text>
        </View>
      </Animated.View>
    );
  }

  // ---- Active round ----
  const round = game.rounds?.[String(viewIndex)];
  if (!round) return null;
  const myPick = round.picks?.[myUid];

  return (
    <Animated.View style={[styles.wrap, { opacity: fadeAnim, transform: [{ scale: scaleAnim }] }]}>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.surface, shadowColor: colors.primary }]}>
        <View style={styles.headerRow}>
          <View style={[styles.roundPill, { backgroundColor: `${colors.primary}1F` }]}>
            <Text style={[styles.roundLabel, { color: colors.primary }]}>Round {viewIndex + 1} of {game.totalRounds}</Text>
          </View>
          <View style={[styles.matchesPill, { backgroundColor: `${colors.success}1F` }]}>
            <Heart size={11} color={colors.success} fill={colors.success} />
            <Text style={[styles.matchesPillText, { color: colors.success }]}>{matches} matched</Text>
          </View>
        </View>

        <Text style={[styles.prompt, { color: colors.textSecondary }]}>Which would you rather rewatch?</Text>

        {myPick ? (
          <View style={styles.postersRow}>
            <PosterChoice title={round.titleA} colors={colors} disabled pickState={myPick === 'A' ? 'me' : 'muted'} onPress={() => {}} />
            <PosterChoice title={round.titleB} colors={colors} disabled pickState={myPick === 'B' ? 'me' : 'muted'} onPress={() => {}} />
          </View>
        ) : (
          <View style={styles.postersRow}>
            <PosterChoice title={round.titleA} colors={colors} disabled={picking} pickState={null} onPress={() => handlePick('A')} />
            <PosterChoice title={round.titleB} colors={colors} disabled={picking} pickState={null} onPress={() => handlePick('B')} />
          </View>
        )}

        {myPick && (
          <View style={[styles.waitingRow, { backgroundColor: colors.bg, borderColor: colors.separator }]}>
            <ActivityIndicator size="small" color={colors.primary} />
            <Text style={[styles.waitingText, { color: colors.textSecondary }]}>
              Picked, waiting for {otherName.split(' ')[0]}…
            </Text>
          </View>
        )}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { maxWidth: '94%', alignItems: 'center' },
  card: {
    width: CARD_WIDTH,
    borderRadius: RADIUS.xl, borderWidth: 1,
    padding: 22,
    shadowOpacity: 0.14, shadowRadius: 20, shadowOffset: { width: 0, height: 8 }, elevation: 6,
  },
  centerPad: { alignItems: 'center', paddingVertical: 30 },

  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  roundPill: { borderRadius: RADIUS.pill, paddingHorizontal: 10, paddingVertical: 5 },
  roundLabel: { ...TYPOGRAPHY.captionBold, textTransform: 'uppercase', letterSpacing: 0.3 },
  resultTag: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, borderRadius: RADIUS.pill, paddingHorizontal: 10, paddingVertical: 5 },
  resultTagText: { ...TYPOGRAPHY.overline },
  matchesPill: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, borderRadius: RADIUS.pill, paddingHorizontal: 10, paddingVertical: 5 },
  matchesPillText: { ...TYPOGRAPHY.overline },

  prompt: { ...TYPOGRAPHY.caption, fontStyle: 'italic', textAlign: 'center', marginBottom: 14 },

  postersRow: { flexDirection: 'row', gap: 14, justifyContent: 'center' },
  posterCol: { flex: 1, alignItems: 'center' },
  posterFrame: {
    width: '100%', aspectRatio: 2 / 3, borderRadius: RADIUS.md, borderWidth: 2,
    overflow: 'hidden',
  },
  posterImg: { width: '100%', height: '100%' },
  posterPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  pickCheck: {
    position: 'absolute', top: 8, right: 8, width: 24, height: 24, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center',
  },
  posterName: { ...TYPOGRAPHY.captionBold, textAlign: 'center', marginTop: SPACING.sm, lineHeight: 17 },
  pickTag: { ...TYPOGRAPHY.micro, textAlign: 'center', marginTop: 2 },

  waitingRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm,
    borderRadius: RADIUS.md, borderWidth: 1, paddingVertical: SPACING.md, marginTop: SPACING.base,
  },
  waitingText: { ...TYPOGRAPHY.caption, textAlign: 'center' },

  actions: { flexDirection: 'row', gap: 10, marginTop: SPACING.base },
  inviteHeader: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 18 },
  inviteIcon: { width: 52, height: 52, borderRadius: RADIUS.md, alignItems: 'center', justifyContent: 'center' },
  inviteTitle: { fontSize: 18, fontFamily: 'Fredoka-SemiBold' },
  inviteSubtitle: { ...TYPOGRAPHY.caption, marginTop: 3, lineHeight: 17 },
  declineBtn: { flex: 1, borderRadius: RADIUS.card, borderWidth: 1, paddingVertical: 15, alignItems: 'center' },
  declineBtnText: { ...TYPOGRAPHY.bodyBold },
  acceptBtn: { borderRadius: RADIUS.card, paddingVertical: 15, alignItems: 'center' },
  acceptBtnText: { ...TYPOGRAPHY.bodyBold, color: '#fff' },
  declinedText: { ...TYPOGRAPHY.bodySmall, textAlign: 'center' },

  finalTitle: { fontSize: 21, fontFamily: 'Fredoka-SemiBold', marginTop: 14, textAlign: 'center' },
  finalSubtitle: { ...TYPOGRAPHY.caption, marginTop: 6, textAlign: 'center', paddingHorizontal: SPACING.sm },
});
