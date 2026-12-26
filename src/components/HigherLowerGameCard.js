import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, Animated } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { TrendingUp, TrendingDown, Star, Check, X as XIcon, Clapperboard, Clock, Trophy } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, RADIUS, SPACING } from '../theme/tokens';
import Buttercup from './Buttercup';
import Confetti from './Confetti';
import {
  listenToGame, respondToGameInvite, submitHigherLowerGuess,
  resolveExpiredHigherLowerRound, HL_ROUND_TIMEOUT_MS,
} from '../services/db';

const CARD_WIDTH = 330;
const REVEAL_DISPLAY_MS = 2600; // how long the "was it higher or lower" result sits on screen before advancing

// A guess button that springs down slightly on press for a bit more
// tactile weight than a plain TouchableOpacity, used for the two big
// Higher/Lower actions.
function PressableScale({ onPress, disabled, style, children }) {
  const scale = useRef(new Animated.Value(1)).current;
  const pressIn = () => Animated.spring(scale, { toValue: 0.96, useNativeDriver: true, speed: 40 }).start();
  const pressOut = () => Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 24, bounciness: 6 }).start();
  return (
    <Animated.View style={[{ transform: [{ scale }] }, style]}>
      <TouchableOpacity
        activeOpacity={0.9}
        disabled={disabled}
        onPress={onPress}
        onPressIn={pressIn}
        onPressOut={pressOut}
        style={styles.pressableFill}
      >
        {children}
      </TouchableOpacity>
    </Animated.View>
  );
}

// One mini poster+name+rating row, used for both the visible title and the
// hidden one (rating just gets swapped for a "?" badge until reveal).
function TitleRow({ title, colors, hideRating, ratingOverride }) {
  return (
    <View style={styles.titleRow}>
      {title.thumbnailUrl ? (
        <Image
          source={{ uri: title.thumbnailUrl }}
          style={[styles.poster, { backgroundColor: colors.bg }]}
          contentFit="cover"
          transition={150}
        />
      ) : (
        <View style={[styles.poster, styles.posterPlaceholder, { backgroundColor: colors.bg }]}>
          <Clapperboard size={22} color={colors.textSecondary} />
        </View>
      )}
      <View style={styles.titleInfo}>
        <Text style={[styles.titleName, { color: colors.text }]} numberOfLines={2}>{title.name}</Text>
        {title.year && <Text style={[styles.titleYear, { color: colors.textSecondary }]}>{title.year}</Text>}
      </View>
      {hideRating ? (
        <View style={[styles.ratingBadge, styles.hiddenBadge, { backgroundColor: colors.bg, borderColor: colors.separator }]}>
          <Text style={[styles.hiddenBadgeText, { color: colors.textSecondary }]}>?</Text>
        </View>
      ) : (
        <View style={[styles.ratingBadge, { backgroundColor: `${colors.secondary}26`, borderColor: `${colors.secondary}66` }]}>
          <Star size={13} color={colors.secondary} fill={colors.secondary} />
          <Text style={[styles.ratingBadgeText, { color: colors.text }]}>
            {(ratingOverride ?? title.tmdbRating)?.toFixed(1)}
          </Text>
        </View>
      )}
    </View>
  );
}

export default function HigherLowerGameCard({ message, currentUser, chatId }) {
  const colors = useThemeColors();
  const gameId = message.gameId;
  const myUid = currentUser.uid;

  const [game, setGame] = useState(null);
  const [viewIndex, setViewIndex] = useState(null); // round currently shown to the user
  const [pendingReveal, setPendingReveal] = useState(null); // { ...round, index } while showing a result
  const [guessing, setGuessing] = useState(false);
  const shownRevealRef = useRef(-1); // highest round index whose reveal beat we've already played, so re-renders/remounts don't replay it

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

  // Advances the locally-displayed round only once the round it's leaving
  // behind is actually revealed, lets us show a "was it higher or lower"
  // beat for whoever's screen just caught up, whether that's the guesser
  // who triggered the reveal or the other player opening the chat later.
  //
  // Driven off "is the round AT viewIndex revealed", not off
  // currentRoundIndex changing, on the final round the game just flips to
  // 'completed' without currentRoundIndex moving, so comparing indices alone
  // would silently skip that last reveal.
  useEffect(() => {
    if (!game) return;

    if (viewIndex === null) {
      const targetIndex = game.status === 'completed' ? game.totalRounds - 1 : game.currentRoundIndex;
      // Bootstrapping into an already-finished (or already-revealed) round,
      // e.g. reopening a completed game, or the card remounting mid-game,
      // shouldn't replay a reveal beat that already happened.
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

  // Lazily nudges a stuck round along if it's been sitting past the
  // timeout, harmless no-op if it isn't actually expired.
  useEffect(() => {
    if (!game || game.status !== 'active') return;
    const activatedMs = game.activatedAt?.toDate ? game.activatedAt.toDate().getTime() : 0;
    if (activatedMs && Date.now() - activatedMs > HL_ROUND_TIMEOUT_MS) {
      resolveExpiredHigherLowerRound(chatId, gameId).catch(() => {});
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
  const handleGuess = (guess) => {
    if (guessing) return;
    Haptics.selectionAsync();
    setGuessing(true);
    submitHigherLowerGuess(chatId, gameId, myUid, guess)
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
            <LinearGradient
              colors={[colors.primary, colors.secondary]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.inviteIcon}
            >
              <Clapperboard size={26} color="#fff" />
            </LinearGradient>
            <View style={{ flex: 1 }}>
              <Text style={[styles.inviteTitle, { color: colors.text }]}>Higher or Lower</Text>
              <Text style={[styles.inviteSubtitle, { color: colors.textSecondary }]}>
                {game.totalRounds} rounds · guess if the hidden title rates higher or lower
              </Text>
            </View>
          </View>
          {isInvitee ? (
            <View style={styles.actions}>
              <TouchableOpacity style={[styles.declineBtn, { borderColor: colors.border }]} onPress={handleDecline} activeOpacity={0.8}>
                <Text style={[styles.declineBtnText, { color: colors.textSecondary }]}>Decline</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleAccept} activeOpacity={0.85} style={{ flex: 1 }}>
                <LinearGradient
                  colors={[colors.primary, colors.secondary]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.acceptBtn}
                >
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
          <Text style={[styles.declinedText, { color: colors.textSecondary }]}>
            {otherName} isn't up for a game right now
          </Text>
        </View>
      </Animated.View>
    );
  }

  // ---- Reveal beat (shown after either player's guess resolves a round) ----
  if (pendingReveal) {
    const r = pendingReveal;
    const actual = r.titleB.tmdbRating > r.titleA.tmdbRating ? 'higher'
      : r.titleB.tmdbRating < r.titleA.tmdbRating ? 'lower' : 'tie';
    const iWasCorrect = r.correctUids?.includes(myUid);
    return (
      <Animated.View style={[styles.wrap, { opacity: fadeAnim, transform: [{ scale: scaleAnim }] }]}>
        <Animated.View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.surface, shadowColor: colors.primary, transform: [{ scale: revealScale }] }]}>
          {iWasCorrect && <Confetti />}
          <View style={styles.headerRow}>
            <View style={[styles.roundPill, { backgroundColor: `${colors.primary}1F` }]}>
              <Text style={[styles.roundLabel, { color: colors.primary }]}>Round {r.index + 1} of {game.totalRounds}</Text>
            </View>
            <View style={[
              styles.resultTag,
              { backgroundColor: iWasCorrect ? `${colors.success}26` : `${colors.lost}26` },
            ]}>
              {iWasCorrect
                ? <Check size={13} color={colors.success} />
                : <XIcon size={13} color={colors.lost} />}
              <Text style={[styles.resultTagText, { color: iWasCorrect ? colors.success : colors.lost }]}>
                {iWasCorrect ? 'Correct' : 'Missed it'}
              </Text>
            </View>
          </View>

          <TitleRow title={r.titleA} colors={colors} />
          <View style={styles.vsRow}>
            <View style={[styles.vsLine, { backgroundColor: colors.border }]} />
            {actual === 'higher' ? <TrendingUp size={18} color={colors.success} /> : actual === 'lower' ? <TrendingDown size={18} color={colors.lost} /> : <Star size={16} color={colors.secondary} />}
            <Text style={[styles.vsText, { color: colors.textSecondary }]}>
              {actual === 'tie' ? 'Same rating!' : `Rated ${actual}`}
            </Text>
            <View style={[styles.vsLine, { backgroundColor: colors.border }]} />
          </View>
          <TitleRow title={r.titleB} colors={colors} ratingOverride={r.titleB.tmdbRating} />

          <View style={[styles.resultRow, { borderTopColor: colors.border }]}>
            {[myUid, otherUid].map((uid) => {
              const guess = r.guesses?.[uid];
              const correct = r.correctUids?.includes(uid);
              return (
                <View key={uid} style={styles.resultItem}>
                  {!guess ? (
                    <Clock size={15} color={colors.textSecondary} />
                  ) : correct ? (
                    <Check size={15} color={colors.success} />
                  ) : (
                    <XIcon size={15} color={colors.lost} />
                  )}
                  <Text style={[styles.resultName, { color: colors.textSecondary }]} numberOfLines={1}>
                    {uid === myUid ? 'You' : otherName}{guess ? ` guessed ${guess}` : " didn't guess in time"}
                  </Text>
                </View>
              );
            })}
          </View>
        </Animated.View>
      </Animated.View>
    );
  }

  // ---- Completed: final score ----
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

        <TitleRow title={round.titleA} colors={colors} />
        <View style={styles.vsRow}>
          <View style={[styles.vsLine, { backgroundColor: colors.border }]} />
          <Text style={[styles.vsText, { color: colors.textSecondary }]}>is the next one rated…</Text>
          <View style={[styles.vsLine, { backgroundColor: colors.border }]} />
        </View>
        <TitleRow title={round.titleB} colors={colors} hideRating />

        {myGuess ? (
          <View style={[styles.waitingRow, { backgroundColor: colors.bg, borderColor: colors.separator }]}>
            <ActivityIndicator size="small" color={colors.primary} />
            <Text style={[styles.waitingText, { color: colors.textSecondary }]}>
              You guessed {myGuess}, waiting for {otherName.split(' ')[0]}…
            </Text>
          </View>
        ) : (
          <View style={styles.actions}>
            <PressableScale style={{ flex: 1 }} onPress={() => handleGuess('lower')} disabled={guessing}>
              <View style={[styles.guessBtn, { backgroundColor: `${colors.lost}1A`, borderColor: `${colors.lost}66` }]}>
                <View style={[styles.guessIconCircle, { backgroundColor: `${colors.lost}26` }]}>
                  <TrendingDown size={20} color={colors.lost} />
                </View>
                <Text style={[styles.guessBtnText, { color: colors.lost }]}>Lower</Text>
              </View>
            </PressableScale>
            <PressableScale style={{ flex: 1 }} onPress={() => handleGuess('higher')} disabled={guessing}>
              <View style={[styles.guessBtn, { backgroundColor: `${colors.success}1A`, borderColor: `${colors.success}66` }]}>
                <View style={[styles.guessIconCircle, { backgroundColor: `${colors.success}26` }]}>
                  <TrendingUp size={20} color={colors.success} />
                </View>
                <Text style={[styles.guessBtnText, { color: colors.success }]}>Higher</Text>
              </View>
            </PressableScale>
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
  pressableFill: { width: '100%' },

  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.base },
  roundPill: { borderRadius: RADIUS.pill, paddingHorizontal: 10, paddingVertical: 5 },
  roundLabel: { ...TYPOGRAPHY.captionBold, textTransform: 'uppercase', letterSpacing: 0.3 },
  scoreLabel: { ...TYPOGRAPHY.captionBold },
  resultTag: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, borderRadius: RADIUS.pill, paddingHorizontal: 10, paddingVertical: 5 },
  resultTagText: { ...TYPOGRAPHY.overline },

  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10 },
  poster: { width: 56, height: 82, borderRadius: 12 },
  posterPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  titleInfo: { flex: 1 },
  titleName: { fontSize: 16, fontFamily: 'Nunito-Bold', lineHeight: 21 },
  titleYear: { ...TYPOGRAPHY.caption, marginTop: 3 },
  ratingBadge: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.xs,
    borderRadius: RADIUS.pill, borderWidth: 1,
    paddingHorizontal: 10, paddingVertical: 6,
  },
  ratingBadgeText: { ...TYPOGRAPHY.bodySmallBold },
  hiddenBadge: { paddingHorizontal: 13 },
  hiddenBadgeText: { fontSize: 16, fontFamily: 'Fredoka-SemiBold' },

  vsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm, paddingVertical: SPACING.sm },
  vsLine: { flex: 1, height: 1, opacity: 0.7 },
  vsText: { ...TYPOGRAPHY.caption, fontStyle: 'italic' },

  actions: { flexDirection: 'row', gap: 10, marginTop: SPACING.base },
  guessBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
    borderRadius: RADIUS.card, borderWidth: 1.5, paddingVertical: SPACING.base,
  },
  guessIconCircle: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  guessBtnText: { ...TYPOGRAPHY.bodyBold },
  waitingRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm,
    borderRadius: RADIUS.md, borderWidth: 1, paddingVertical: SPACING.md, marginTop: SPACING.base,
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
