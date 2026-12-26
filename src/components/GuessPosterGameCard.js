import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, Animated } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Check, X as XIcon, Clock, Image as ImageIcon, Trophy } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, RADIUS, SPACING } from '../theme/tokens';
import Buttercup from './Buttercup';
import Confetti from './Confetti';
import {
  listenToGame, respondToGameInvite, submitGuessPosterGuess,
  resolveExpiredGuessPosterRound, GTP_ROUND_TIMEOUT_MS,
} from '../services/db';

const CARD_WIDTH = 330;
const REVEAL_DISPLAY_MS = 2800;

// The crop viewport: a fixed square window that shows only a small,
// zoomed-in slice of the full poster. Cleanest way to do this in RN without
// a native image-manipulation lib, render the poster at ZOOM× the
// viewport's size (same aspect ratio as a real poster, 2:3) inside an
// `overflow: hidden` box, then shift it with a negative transform so only
// the stored cropX/cropY window falls inside the box. cropX/cropY (0..1)
// are chosen once when the round is created (see pickGuessPosterRounds in
// db.js) so every viewer sees the identical crop.
const VIEWPORT = 220;
const ZOOM = 2.7;
const IMG_W = VIEWPORT * ZOOM;
const IMG_H = IMG_W * 1.5; // TMDb posters are 2:3 (w:h)

function CroppedPoster({ uri, cropX, cropY, colors, revealed }) {
  const offsetX = -cropX * (IMG_W - VIEWPORT);
  const offsetY = -cropY * (IMG_H - VIEWPORT);
  return (
    <View style={[styles.viewport, { backgroundColor: colors.bg, borderColor: colors.separator }]}>
      {uri ? (
        <Image
          source={{ uri }}
          style={[
            styles.viewportImg,
            revealed
              ? { width: VIEWPORT, height: VIEWPORT * 1.5, transform: [] }
              : { width: IMG_W, height: IMG_H, transform: [{ translateX: offsetX }, { translateY: offsetY }] },
          ]}
          contentFit="cover"
          transition={200}
        />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.viewportPlaceholder]}>
          <ImageIcon size={28} color={colors.textSecondary} />
        </View>
      )}
      {!revealed && (
        <View pointerEvents="none" style={[styles.zoomBadge, { backgroundColor: 'rgba(0,0,0,0.55)' }]}>
          <Text style={styles.zoomBadgeText}>zoomed in</Text>
        </View>
      )}
    </View>
  );
}

function OptionButton({ option, onPress, disabled, state, colors }) {
  // state: null (idle) | 'picked' | 'correct' | 'wrong' | 'muted'
  const scale = useRef(new Animated.Value(1)).current;
  const pressIn = () => Animated.spring(scale, { toValue: 0.96, useNativeDriver: true, speed: 40 }).start();
  const pressOut = () => Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 24, bounciness: 6 }).start();

  let bg = colors.bg, border = colors.border, textColor = colors.text;
  if (state === 'picked') { bg = `${colors.primary}1F`; border = colors.primary; textColor = colors.primary; }
  if (state === 'correct') { bg = `${colors.success}1F`; border = colors.success; textColor = colors.success; }
  if (state === 'wrong') { bg = `${colors.lost}1F`; border = colors.lost; textColor = colors.lost; }
  if (state === 'muted') { textColor = colors.textSecondary; }

  return (
    <Animated.View style={[styles.optionWrap, { transform: [{ scale }] }]}>
      <TouchableOpacity
        activeOpacity={0.88}
        disabled={disabled}
        onPress={onPress}
        onPressIn={pressIn}
        onPressOut={pressOut}
        style={[styles.optionBtn, { backgroundColor: bg, borderColor: border }]}
      >
        <Text style={[styles.optionText, { color: textColor }]} numberOfLines={2}>{option.name}</Text>
        {option.year && <Text style={[styles.optionYear, { color: colors.textSecondary }]}>{option.year}</Text>}
        {state === 'correct' && <Check size={14} color={colors.success} style={styles.optionIcon} />}
        {state === 'wrong' && <XIcon size={14} color={colors.lost} style={styles.optionIcon} />}
      </TouchableOpacity>
    </Animated.View>
  );
}

export default function GuessPosterGameCard({ message, currentUser, chatId }) {
  const colors = useThemeColors();
  const gameId = message.gameId;
  const myUid = currentUser.uid;

  const [game, setGame] = useState(null);
  const [viewIndex, setViewIndex] = useState(null);
  const [pendingReveal, setPendingReveal] = useState(null);
  const [guessing, setGuessing] = useState(false);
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

  // Same "advance only once the viewed round is actually revealed" pattern
  // as HigherLowerGameCard, see its comment for why this is keyed off
  // round.revealed rather than currentRoundIndex.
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
        round.correctUids?.includes(myUid)
          ? Haptics.NotificationFeedbackType.Success
          : Haptics.NotificationFeedbackType.Warning
      );
      const t = setTimeout(() => {
        setPendingReveal(null);
        setViewIndex((idx) => Math.min(idx + 1, game.totalRounds - 1));
      }, REVEAL_DISPLAY_MS);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, viewIndex]);

  useEffect(() => {
    if (!game || game.status !== 'active') return;
    const activatedMs = game.activatedAt?.toDate ? game.activatedAt.toDate().getTime() : 0;
    if (activatedMs && Date.now() - activatedMs > GTP_ROUND_TIMEOUT_MS) {
      resolveExpiredGuessPosterRound(chatId, gameId).catch(() => {});
    }
  }, [game?.activatedAt, game?.status, chatId, gameId]);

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
  const myScore = game.scores?.[myUid] || 0;
  const otherScore = game.scores?.[otherUid] || 0;

  const handleAccept = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    respondToGameInvite(chatId, gameId, true).catch(() => {});
  };
  const handleDecline = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    respondToGameInvite(chatId, gameId, false).catch(() => {});
  };
  const handleGuess = (optionKey) => {
    if (guessing) return;
    Haptics.selectionAsync();
    setGuessing(true);
    submitGuessPosterGuess(chatId, gameId, myUid, optionKey)
      .catch(() => {})
      .finally(() => setGuessing(false));
  };

  // ---- Pending invite ----
  if (game.status === 'pending') {
    const isInvitee = myUid !== game.createdBy;
    return (
      <Animated.View style={[styles.wrap, { opacity: fadeAnim, transform: [{ scale: scaleAnim }] }]}>
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.surface, shadowColor: colors.primary }]}>
          <View style={styles.inviteHeader}>
            <LinearGradient colors={[colors.tertiary, colors.primary]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.inviteIcon}>
              <ImageIcon size={26} color="#fff" />
            </LinearGradient>
            <View style={{ flex: 1 }}>
              <Text style={[styles.inviteTitle, { color: colors.text }]}>Guess the Poster</Text>
              <Text style={[styles.inviteSubtitle, { color: colors.textSecondary }]}>
                {game.totalRounds} rounds · name the title from a zoomed-in poster
              </Text>
            </View>
          </View>
          {isInvitee ? (
            <View style={styles.actions}>
              <TouchableOpacity style={[styles.declineBtn, { borderColor: colors.border }]} onPress={handleDecline} activeOpacity={0.8}>
                <Text style={[styles.declineBtnText, { color: colors.textSecondary }]}>Decline</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleAccept} activeOpacity={0.85} style={{ flex: 1 }}>
                <LinearGradient colors={[colors.tertiary, colors.primary]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.acceptBtn}>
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
    const iWasCorrect = r.correctUids?.includes(myUid);
    return (
      <Animated.View style={[styles.wrap, { opacity: fadeAnim, transform: [{ scale: scaleAnim }] }]}>
        <Animated.View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.surface, shadowColor: colors.primary, transform: [{ scale: revealScale }] }]}>
          {iWasCorrect && <Confetti />}
          <View style={styles.headerRow}>
            <View style={[styles.roundPill, { backgroundColor: `${colors.primary}1F` }]}>
              <Text style={[styles.roundLabel, { color: colors.primary }]}>Round {r.index + 1} of {game.totalRounds}</Text>
            </View>
            <View style={[styles.resultTag, { backgroundColor: iWasCorrect ? `${colors.success}26` : `${colors.lost}26` }]}>
              {iWasCorrect ? <Check size={13} color={colors.success} /> : <XIcon size={13} color={colors.lost} />}
              <Text style={[styles.resultTagText, { color: iWasCorrect ? colors.success : colors.lost }]}>
                {iWasCorrect ? 'Correct' : 'Missed it'}
              </Text>
            </View>
          </View>

          <View style={styles.revealBody}>
            <CroppedPoster uri={r.answer.posterUrl} cropX={r.cropX} cropY={r.cropY} colors={colors} revealed />
            <View style={styles.revealInfo}>
              <Text style={[styles.answerName, { color: colors.text }]} numberOfLines={2}>{r.answer.name}</Text>
              {r.answer.year && <Text style={[styles.titleYear, { color: colors.textSecondary }]}>{r.answer.year}</Text>}
            </View>
          </View>

          <View style={[styles.resultRow, { borderTopColor: colors.border }]}>
            {[myUid, otherUid].map((uid) => {
              const guessKey = r.guesses?.[uid];
              const guessOpt = r.options?.find((o) => o.key === guessKey);
              const correct = r.correctUids?.includes(uid);
              return (
                <View key={uid} style={styles.resultItem}>
                  {!guessKey ? (
                    <Clock size={15} color={colors.textSecondary} />
                  ) : correct ? (
                    <Check size={15} color={colors.success} />
                  ) : (
                    <XIcon size={15} color={colors.lost} />
                  )}
                  <Text style={[styles.resultName, { color: colors.textSecondary }]} numberOfLines={1}>
                    {uid === myUid ? 'You' : otherName}{guessOpt ? ` guessed ${guessOpt.name}` : " didn't guess in time"}
                  </Text>
                </View>
              );
            })}
          </View>
        </Animated.View>
      </Animated.View>
    );
  }

  // ---- Completed ----
  if (game.status === 'completed') {
    const iWon = myScore > otherScore;
    const tied = myScore === otherScore;
    return (
      <Animated.View style={[styles.wrap, { opacity: fadeAnim, transform: [{ scale: scaleAnim }] }]}>
        <View style={[styles.card, styles.centerPad, { backgroundColor: colors.surface, borderColor: colors.surface, shadowColor: colors.primary }]}>
          {iWon && <Confetti />}
          {iWon && (
            <View style={[styles.trophyBadge, { backgroundColor: `${colors.secondary}26`, borderColor: `${colors.secondary}66` }]}>
              <Trophy size={14} color={colors.secondary} fill={colors.secondary} />
              <Text style={[styles.trophyBadgeText, { color: colors.secondary }]}>Winner</Text>
            </View>
          )}
          <Buttercup size={84} pose={iWon ? 'excited' : tied ? 'happy' : 'sleepy'} />
          <Text style={[styles.finalTitle, { color: colors.text }]}>
            {iWon ? 'You won! 🏆' : tied ? "It's a tie!" : 'Better luck next time'}
          </Text>
          <View style={styles.finalScoreRow}>
            <View style={styles.finalScoreCol}>
              <Text style={[styles.finalScoreNum, { color: iWon ? colors.primary : colors.text }]}>{myScore}</Text>
              <Text style={[styles.finalScoreName, { color: colors.textSecondary }]}>You</Text>
            </View>
            <Text style={[styles.finalScoreDash, { color: colors.textSecondary }]}>–</Text>
            <View style={styles.finalScoreCol}>
              <Text style={[styles.finalScoreNum, { color: !iWon && !tied ? colors.primary : colors.text }]}>{otherScore}</Text>
              <Text style={[styles.finalScoreName, { color: colors.textSecondary }]} numberOfLines={1}>{otherName}</Text>
            </View>
          </View>
        </View>
      </Animated.View>
    );
  }

  // ---- Active round ----
  const round = game.rounds?.[String(viewIndex)];
  if (!round) return null;
  const myGuess = round.guesses?.[myUid];

  return (
    <Animated.View style={[styles.wrap, { opacity: fadeAnim, transform: [{ scale: scaleAnim }] }]}>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.surface, shadowColor: colors.primary }]}>
        <View style={styles.headerRow}>
          <View style={[styles.roundPill, { backgroundColor: `${colors.primary}1F` }]}>
            <Text style={[styles.roundLabel, { color: colors.primary }]}>Round {viewIndex + 1} of {game.totalRounds}</Text>
          </View>
          <Text style={[styles.scoreLabel, { color: colors.textSecondary }]}>
            You {myScore} · {otherScore} {otherName.split(' ')[0]}
          </Text>
        </View>

        <View style={styles.centerPoster}>
          <CroppedPoster uri={round.answer?.posterUrl} cropX={round.cropX} cropY={round.cropY} colors={colors} revealed={false} />
        </View>

        {myGuess ? (
          <View style={[styles.waitingRow, { backgroundColor: colors.bg, borderColor: colors.separator }]}>
            <ActivityIndicator size="small" color={colors.primary} />
            <Text style={[styles.waitingText, { color: colors.textSecondary }]}>
              Guess in, waiting for {otherName.split(' ')[0]}…
            </Text>
          </View>
        ) : (
          <View style={styles.optionsGrid}>
            {(round.options || []).map((opt) => (
              <OptionButton
                key={opt.key}
                option={opt}
                colors={colors}
                disabled={guessing}
                state={null}
                onPress={() => handleGuess(opt.key)}
              />
            ))}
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

  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.base },
  roundPill: { borderRadius: RADIUS.pill, paddingHorizontal: 10, paddingVertical: 5 },
  roundLabel: { ...TYPOGRAPHY.captionBold, textTransform: 'uppercase', letterSpacing: 0.3 },
  scoreLabel: { ...TYPOGRAPHY.captionBold },
  resultTag: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, borderRadius: RADIUS.pill, paddingHorizontal: 10, paddingVertical: 5 },
  resultTagText: { ...TYPOGRAPHY.overline },

  centerPoster: { alignItems: 'center', marginBottom: SPACING.base },
  viewport: {
    width: VIEWPORT, height: VIEWPORT, borderRadius: RADIUS.lg, borderWidth: 1,
    overflow: 'hidden', alignItems: 'center', justifyContent: 'center',
  },
  viewportImg: { position: 'absolute' },
  viewportPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  zoomBadge: {
    position: 'absolute', bottom: 8, alignSelf: 'center',
    borderRadius: RADIUS.pill, paddingHorizontal: 10, paddingVertical: SPACING.xs,
  },
  zoomBadgeText: { color: '#fff', ...TYPOGRAPHY.overline, letterSpacing: 0.3 },

  optionsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between' },
  optionWrap: { width: '48%' },
  optionBtn: {
    borderRadius: RADIUS.md, borderWidth: 1.5, paddingHorizontal: SPACING.md, paddingVertical: SPACING.md,
    minHeight: 62, justifyContent: 'center',
  },
  optionText: { ...TYPOGRAPHY.captionBold, lineHeight: 17 },
  optionYear: { ...TYPOGRAPHY.micro, marginTop: 2 },
  optionIcon: { position: 'absolute', top: 8, right: 8 },

  revealBody: { flexDirection: 'row', alignItems: 'center', gap: SPACING.base },
  revealInfo: { flex: 1 },
  answerName: { ...TYPOGRAPHY.headingXS, lineHeight: 22 },
  titleYear: { ...TYPOGRAPHY.caption, marginTop: SPACING.xs },

  actions: { flexDirection: 'row', gap: 10, marginTop: SPACING.base },
  waitingRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm,
    borderRadius: RADIUS.md, borderWidth: 1, paddingVertical: SPACING.md,
  },
  waitingText: { ...TYPOGRAPHY.caption, textAlign: 'center' },

  inviteHeader: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 18 },
  inviteIcon: { width: 52, height: 52, borderRadius: RADIUS.md, alignItems: 'center', justifyContent: 'center' },
  inviteTitle: { fontSize: 18, fontFamily: 'Fredoka-SemiBold' },
  inviteSubtitle: { ...TYPOGRAPHY.caption, marginTop: 3, lineHeight: 17 },
  declineBtn: { flex: 1, borderRadius: RADIUS.card, borderWidth: 1, paddingVertical: 15, alignItems: 'center' },
  declineBtnText: { ...TYPOGRAPHY.bodyBold },
  acceptBtn: { borderRadius: RADIUS.card, paddingVertical: 15, alignItems: 'center' },
  acceptBtnText: { ...TYPOGRAPHY.bodyBold, color: '#fff' },
  declinedText: { ...TYPOGRAPHY.bodySmall, textAlign: 'center' },

  resultRow: { marginTop: SPACING.base, paddingTop: 14, borderTopWidth: 1, gap: SPACING.sm },
  resultItem: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  resultName: { ...TYPOGRAPHY.caption, flex: 1 },

  trophyBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    borderRadius: RADIUS.pill, borderWidth: 1, paddingHorizontal: SPACING.md, paddingVertical: 6,
    marginBottom: SPACING.md,
  },
  trophyBadgeText: { ...TYPOGRAPHY.captionBold, textTransform: 'uppercase', letterSpacing: 0.4 },
  finalTitle: { fontSize: 21, fontFamily: 'Fredoka-SemiBold', marginTop: 14 },
  finalScoreRow: { flexDirection: 'row', alignItems: 'center', gap: 22, marginTop: 18 },
  finalScoreCol: { alignItems: 'center', minWidth: 76 },
  finalScoreNum: { fontSize: 40, fontFamily: 'Fredoka-SemiBold' },
  finalScoreName: { ...TYPOGRAPHY.caption, marginTop: 3 },
  finalScoreDash: { fontSize: 24, fontFamily: 'Nunito' },
});
