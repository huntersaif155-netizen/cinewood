import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, FlatList, TextInput, TouchableOpacity, ActivityIndicator, Alert,
  Share, Modal,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useHeaderHeight } from '@react-navigation/elements';
import { Image } from 'expo-image';
import { Heart, Send, Gavel, Clock, MessageCircle, Trophy, Copy, Share2, Check } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import * as Clipboard from 'expo-clipboard';
// Easing MUST come from react-native-reanimated here, not react-native —
// withTiming runs on the UI thread as a worklet, and react-native's Easing
// functions aren't worklet-compatible (that's exactly this crash).
import Animated, { useSharedValue, useAnimatedStyle, withTiming, withSpring, withSequence, FadeInUp, ZoomIn, Easing } from 'react-native-reanimated';
import Confetti from '../components/Confetti';
import AnimatedNumber from '../components/AnimatedNumber';
import { useThemeColors } from '../theme/palette';
import { SPACING, RADIUS, TYPOGRAPHY, shadow } from '../theme/tokens';
import { auth } from '../services/firebase';
import { sendEmailVerification } from 'firebase/auth';
import { getUserProfile } from '../services/db';
import InfoButton from '../components/InfoButton';
import ShareDuelModal from '../components/ShareDuelModal';
import {
  listenToDuel, listenToDuelMessages, listenToMyVote, listenToMyDuelLike,
  toggleDuelLike, postDuelMessage, endDuel, castDuelVote, getDuelResults, makeClientMessageId,
} from '../services/duelsApi';

function timeLeft(deadlineIso) {
  if (!deadlineIso) return null;
  const ms = new Date(deadlineIso).getTime() - Date.now();
  if (ms <= 0) return 'Voting closed';
  const hrs = Math.floor(ms / 3_600_000);
  if (hrs >= 1) return `${hrs}h left to vote`;
  const mins = Math.max(1, Math.floor(ms / 60_000));
  return `${mins}m left to vote`;
}

function MessageBubble({ message, isMine, colors, index }) {
  return (
    <Animated.View
      // Plays once per bubble, the moment it first mounts — which covers
      // both cases: a stagger across every message already there when you
      // open the debate, AND a single bubble's own entrance the instant a
      // new one arrives live, since that's also a first mount. Capped
      // delay so opening a long transcript doesn't make the oldest visible
      // message wait a full second to appear.
      entering={FadeInUp.delay(Math.min(index * 35, 300)).duration(220).easing(Easing.out(Easing.cubic))}
      style={{ alignItems: isMine ? 'flex-end' : 'flex-start', marginBottom: SPACING.sm, opacity: message._pending ? 0.55 : 1 }}>
      {!isMine ? (
        <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginBottom: 2, marginLeft: 4 }}>
          {message.senderName || 'Someone'}
        </Text>
      ) : null}
      <View
        style={{
          maxWidth: '82%', paddingVertical: 9, paddingHorizontal: 13, borderRadius: RADIUS.lg,
          backgroundColor: isMine ? colors.primary : colors.surface,
          borderBottomRightRadius: isMine ? 4 : RADIUS.lg,
          borderBottomLeftRadius: isMine ? RADIUS.lg : 4,
        }}
      >
        <Text style={{ ...TYPOGRAPHY.body, color: isMine ? '#fff' : colors.text }}>{message.text}</Text>
      </View>
    </Animated.View>
  );
}

// Thicker, animated two-segment bar visualizing a vote split — used both
// for the final results AND live while voting is still open (fed straight
// from the duel doc's running communityVoteCount*/judgeVoteCount* fields,
// which the Worker updates on every single vote — see routes/votes.js —
// and which this screen already receives in real time via listenToDuel,
// so "live" here costs nothing extra: no polling, no new endpoint).
// Width is driven by reanimated's UI thread, same approach as
// HomeProgressCard's XP bar, so a vote landing while this is on screen
// visibly, smoothly shifts the balance rather than snapping.
const VOTE_BAR_EASE = Easing.bezier(0.23, 1, 0.32, 1);

function VoteBar({ a, b, colors, labelA, labelB, live }) {
  const total = Math.max(a + b, 1);
  const pctA = Math.round((a / total) * 100);
  const pctB = 100 - pctA;
  const widthA = useSharedValue(pctA);

  useEffect(() => {
    widthA.value = withTiming(pctA, { duration: 550, easing: VOTE_BAR_EASE });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pctA]);

  const barStyleA = useAnimatedStyle(() => ({ width: `${widthA.value}%` }));

  return (
    <View style={{ marginTop: 6 }}>
      <View className="flex-row items-center justify-between" style={{ marginBottom: 6 }}>
        <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.primary }} numberOfLines={1}>
          <AnimatedNumber value={pctA} style={{ ...TYPOGRAPHY.captionBold, color: colors.primary }} />% {labelA}
        </Text>
        {live && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.success }} />
            <Text style={{ ...TYPOGRAPHY.overline, color: colors.textSecondary }}>LIVE</Text>
          </View>
        )}
        <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.tertiary }} numberOfLines={1}>
          {labelB} <AnimatedNumber value={pctB} style={{ ...TYPOGRAPHY.captionBold, color: colors.tertiary }} />%
        </Text>
      </View>
      <View style={{ flexDirection: 'row', height: 14, borderRadius: 7, overflow: 'hidden', backgroundColor: colors.border }}>
        <Animated.View style={[{ backgroundColor: colors.primary }, barStyleA]} />
        <View style={{ flex: 1, backgroundColor: colors.tertiary }} />
      </View>
      <View className="flex-row items-center justify-between" style={{ marginTop: 4 }}>
        <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>
          <AnimatedNumber value={a} style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }} /> vote{a === 1 ? '' : 's'}
        </Text>
        <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>
          <AnimatedNumber value={b} style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }} /> vote{b === 1 ? '' : 's'}
        </Text>
      </View>
    </View>
  );
}

export default function DuelDetailScreen({ route, navigation }) {
  const { duelId } = route.params;
  const colors = useThemeColors();
  const headerHeight = useHeaderHeight();
  const myUid = auth.currentUser?.uid;
  const listRef = useRef(null);

  const [duel, setDuel] = useState(null);
  const [profiles, setProfiles] = useState({});
  const [messages, setMessages] = useState([]);
  // Optimistic, not-yet-confirmed-by-Firestore sends — same pattern as
  // ChatScreen's own composer. Reconciled away below once the live
  // listener's snapshot contains a real message with a matching
  // clientMessageId; removed outright if the send actually fails.
  const [pendingMessages, setPendingMessages] = useState([]);
  const [myVote, setMyVote] = useState(null);
  const [optimisticVote, setOptimisticVote] = useState(null);
  const [liked, setLiked] = useState(false);
  const [results, setResults] = useState(null);
  const [copied, setCopied] = useState(false);
  const [shareModalVisible, setShareModalVisible] = useState(false);
  const [winModalVisible, setWinModalVisible] = useState(false);
  const wonAlreadyShownRef = useRef(false); // don't re-pop the modal on every re-render while it's open

  const [draft, setDraft] = useState('');
  const [ending, setEnding] = useState(false);

  useEffect(() => {
    const unsubDuel = listenToDuel(duelId, setDuel);
    const unsubMessages = listenToDuelMessages(duelId, setMessages);
    const unsubVote = listenToMyVote(duelId, setMyVote);
    const unsubLike = listenToMyDuelLike(duelId, setLiked);
    return () => { unsubDuel(); unsubMessages(); unsubVote(); unsubLike(); };
  }, [duelId]);

  useEffect(() => {
    if (!duel?.contestants) return;
    setProfiles((prev) => {
      const missing = duel.contestants.filter((uid) => !prev[uid]);
      if (missing.length) {
        Promise.all(missing.map((uid) => getUserProfile(uid).catch(() => null))).then((results_) => {
          setProfiles((current) => {
            const next = { ...current };
            results_.forEach((p, i) => { if (p) next[missing[i]] = p; });
            return next;
          });
        });
      }
      return prev;
    });
  }, [duel?.contestants]);

  useEffect(() => {
    if (duel?.status === 'finished') {
      getDuelResults(duelId).then(setResults).catch(() => {});
    }
  }, [duel?.status, duelId]);

  // The celebration: pops once when you land on a duel you already know is
  // finished and won, including returning to it later — not just the
  // instant it resolves while you're sitting on the page. Guarded so it
  // fires exactly once per visit to this screen, not on every re-render.
  useEffect(() => {
    if (!results || !myUid || wonAlreadyShownRef.current) return;
    if (results.result === 'win' && results.winnerUid === myUid) {
      wonAlreadyShownRef.current = true;
      setWinModalVisible(true);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
  }, [results, myUid]);

  const handleShareResult = async () => {
    Haptics.selectionAsync();
    const won = results?.winnerUid === myUid;
    const opponentName = myUid === uidA ? nameB : nameA;
    const message = won
      ? `🏆 I won my Cinewood Duel against ${opponentName} over ${duel.contentName}! Watch the debate and vote: ${results?.shareUrl || ''}`
      : `🥊 Check out this Cinewood Duel over ${duel.contentName} — ${nameA} vs ${nameB}: ${results?.shareUrl || ''}`;
    try {
      await Share.share({ message });
    } catch {
      // user dismissed the share sheet — nothing to do
    }
  };

  // Drop any optimistic message once the live listener's real snapshot
  // contains a message with the same clientMessageId — the authoritative
  // copy takes over at that point, same id so the list doesn't visibly jump.
  useEffect(() => {
    setPendingMessages((prev) => prev.filter((p) => !messages.some((m) => m.clientMessageId === p.clientMessageId)));
  }, [messages]);

  // Same reconciliation for the vote: once the real listener catches up,
  // the optimistic placeholder is redundant — drop it.
  useEffect(() => {
    if (myVote) setOptimisticVote(null);
  }, [myVote]);

  useEffect(() => {
    navigation.setOptions({ title: duel?.contentName || 'Duel' });
  }, [duel?.contentName]); // eslint-disable-line react-hooks/exhaustive-deps

  const isContestant = duel?.contestants?.includes(myUid);
  const [uidA, uidB] = duel?.contestants || [];
  // Contestant names need their own fetch (see the effect above) — while
  // that's still in flight, show a quiet placeholder instead of a real-
  // looking-but-wrong "Them" for both sides, and don't let anyone vote
  // against a side whose name hasn't actually loaded yet.
  const namesReady = !!profiles[uidA] && !!profiles[uidB];
  const nameA = profiles[uidA]?.name || 'Them';
  const nameB = profiles[uidB]?.name || 'Them';
  const displayMessages = [...messages, ...pendingMessages];
  const displayVote = myVote || optimisticVote;

  const handleSend = useCallback(async () => {
    // No gate on a prior send here on purpose — same reasoning as
    // ChatScreen's handleSend. A new message typed while the last one is
    // still in flight goes out immediately; its own bubble shows a
    // dimmed/pending state until the live listener confirms it (see
    // MessageBubble's _pending prop and the reconciliation effect above).
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    const clientMessageId = makeClientMessageId();
    setPendingMessages((prev) => [...prev, {
      id: clientMessageId, clientMessageId,
      senderId: myUid, senderName: auth.currentUser?.displayName || 'You',
      text, createdAt: new Date().toISOString(), _pending: true,
    }]);
    try {
      await postDuelMessage(duelId, text, clientMessageId);
    } catch (err) {
      setPendingMessages((prev) => prev.filter((p) => p.clientMessageId !== clientMessageId));
      setDraft(text);
      Alert.alert("Couldn't send", err.message);
    }
  }, [draft, duelId, myUid]);

  const handleEndDebate = () => {
    Alert.alert(
      'End the debate?',
      'This closes the chat and opens 72 hours of community voting. Either of you can do this.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: "I'm Done",
          style: 'destructive',
          onPress: async () => {
            setEnding(true);
            try {
              await endDuel(duelId);
            } catch (err) {
              Alert.alert("Couldn't end the debate", err.message);
            } finally {
              setEnding(false);
            }
          },
        },
      ]
    );
  };

  const handleVote = async (votedFor) => {
    if (myVote || optimisticVote) return; // already voted, optimistically or for real

    try { await auth.currentUser?.reload(); } catch {}
    if (!auth.currentUser?.emailVerified) {
      Alert.alert(
        'Verify your email to vote',
        'Check your inbox for the verification link, then try again. Need a new one?',
        [
          { text: 'Resend link', onPress: () => sendEmailVerification(auth.currentUser).catch(() => {}) },
          { text: 'Cancel', style: 'cancel' },
        ]
      );
      return;
    }

    setOptimisticVote({ votedFor });
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await castDuelVote(duelId, votedFor);
    } catch (err) {
      setOptimisticVote(null);
      Alert.alert("Couldn't cast your vote", err.message);
    }
  };

  const handleCopyId = async () => {
    Haptics.selectionAsync();
    await Clipboard.setStringAsync(duelId);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  // Heart "burst": a quick overshoot pop on the icon plus a ring that
  // expands and fades out behind it — only on the way TO liked, unliking
  // just settles back down with no burst (it's a removal, not a moment).
  const heartScale = useSharedValue(1);
  const ringScale = useSharedValue(0.6);
  const ringOpacity = useSharedValue(0);

  const handleToggleLike = async () => {
    Haptics.selectionAsync();
    const next = !liked;
    setLiked(next);
    if (next) {
      heartScale.value = withSequence(
        withSpring(1.5, { damping: 7, stiffness: 400 }),
        withSpring(1, { damping: 9, stiffness: 260 })
      );
      ringScale.value = 0.6;
      ringOpacity.value = 0.5;
      ringScale.value = withTiming(2.1, { duration: 420, easing: Easing.out(Easing.cubic) });
      ringOpacity.value = withTiming(0, { duration: 420, easing: Easing.out(Easing.cubic) });
    } else {
      heartScale.value = withSpring(1, { damping: 12, stiffness: 300 });
    }
    try {
      await toggleDuelLike(duelId, liked);
    } catch {
      setLiked(!next);
    }
  };

  const heartIconStyle = useAnimatedStyle(() => ({ transform: [{ scale: heartScale.value }] }));
  const heartRingStyle = useAnimatedStyle(() => ({
    transform: [{ scale: ringScale.value }],
    opacity: ringOpacity.value,
  }));

  if (!duel) {
    // No spinner (removed per request) — a plain static skeleton shape of
    // the header that's about to render, so entering the screen doesn't
    // flash an empty view or a loading ceremony. The live listener usually
    // resolves within a beat, so this is only ever on screen briefly.
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.md, padding: SPACING.base, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border }}>
          <View style={{ width: 44, height: 66, borderRadius: RADIUS.sm, backgroundColor: colors.border }} />
          <View style={{ flex: 1, gap: 8 }}>
            <View style={{ width: '70%', height: 14, borderRadius: 4, backgroundColor: colors.border }} />
            <View style={{ width: '45%', height: 11, borderRadius: 4, backgroundColor: colors.border }} />
          </View>
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.bg }}
      behavior="padding"
      keyboardVerticalOffset={headerHeight}
    >
      {/* ---- Header ---- */}
      <View style={{ padding: SPACING.base, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.md }}>
          {duel.posterUrl ? (
            // Not a true cross-screen shared-element morph from the Arena
            // card you tapped — that needs a dedicated transition library
            // (react-navigation-shared-element, or reanimated's
            // sharedTransitionTag on a newer reanimated/react-native-screens
            // pairing than what's confirmed installed here) wired up and
            // tested properly rather than guessed at. This is the safe
            // version: a settling scale+fade on arrival, so the poster
            // still feels like it's "landing" into place instead of just
            // appearing.
            <Animated.View entering={ZoomIn.duration(320).easing(Easing.out(Easing.back(1.2)))}>
              <Image source={{ uri: duel.posterUrl }} style={{ width: 44, height: 66, borderRadius: RADIUS.sm }} contentFit="cover" cachePolicy="memory-disk" />
            </Animated.View>
          ) : (
            <View style={{ width: 44, height: 66, borderRadius: RADIUS.sm, backgroundColor: colors.border }} />
          )}
          <View style={{ flex: 1 }}>
            <Text style={{ ...TYPOGRAPHY.titleSmall, color: colors.text }} numberOfLines={1}>{duel.contentName}</Text>
            <View className="flex-row items-center" style={{ gap: SPACING.sm, marginTop: 3 }}>
              <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.text }} numberOfLines={1}>
                {nameA} <Text style={{ color: colors.secondary }}>{duel.ratings?.[uidA]}/10</Text>
              </Text>
              <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>vs</Text>
              <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.text }} numberOfLines={1}>
                {nameB} <Text style={{ color: colors.secondary }}>{duel.ratings?.[uidB]}/10</Text>
              </Text>
            </View>
            <TouchableOpacity onPress={handleCopyId} activeOpacity={0.6} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 }}>
              <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }} numberOfLines={1}>ID: {duelId}</Text>
              {copied ? <Check size={11} color={colors.primary} /> : <Copy size={11} color={colors.textSecondary} />}
            </TouchableOpacity>
          </View>
        </View>

        {/* Action row — each icon sits in its own grounded chip (consistent
            filled background) instead of loose floating glyphs, and doubles
            as where the "I'm Done" action lives now instead of a full-width
            footer button. */}
        <View className="flex-row items-center" style={{ gap: SPACING.sm, marginTop: SPACING.md }}>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
              <InfoButton
                title="How Duels work"
                message="Two friends who rated a title very differently make their case, back and forth. Either one can end the debate when they're ready, which opens 72 hours of community voting. Whoever gets more votes wins."
                size={15}
              />
            </View>
            {isContestant && duel.status !== 'finished' ? (
              <TouchableOpacity
                onPress={() => navigation.navigate('JudgeDirectory', { inviteForDuelId: duelId })}
                style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}
              >
                <Gavel size={15} color={colors.textSecondary} />
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              onPress={handleCopyId}
              style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}
              accessibilityLabel="Copy duel ID"
            >
              {copied ? <Check size={15} color={colors.primary} /> : <Copy size={15} color={colors.textSecondary} />}
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => { Haptics.selectionAsync(); setShareModalVisible(true); }}
              style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}
              accessibilityLabel="Share this duel in a chat"
            >
              <Share2 size={15} color={colors.textSecondary} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleToggleLike}
              style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}
            >
              <Animated.View
                pointerEvents="none"
                style={[{ position: 'absolute', width: 30, height: 30, borderRadius: 15, borderWidth: 1.5, borderColor: colors.lost }, heartRingStyle]}
              />
              <Animated.View style={heartIconStyle}>
                <Heart size={15} color={liked ? colors.lost : colors.textSecondary} fill={liked ? colors.lost : 'transparent'} />
              </Animated.View>
            </TouchableOpacity>
          </View>

          {duel.status === 'ongoing' && isContestant ? (
            <TouchableOpacity
              onPress={handleEndDebate}
              disabled={ending}
              style={{ marginLeft: 'auto', paddingVertical: 7, paddingHorizontal: 14, borderRadius: RADIUS.pill, backgroundColor: `${colors.primary}1F`, opacity: ending ? 0.5 : 1 }}
            >
              <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.primary }}>{ending ? 'Ending…' : "I'm Done"}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {/* ---- Transcript ---- */}
      <FlatList
        ref={listRef}
        data={displayMessages}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ padding: SPACING.base, flexGrow: 1, justifyContent: displayMessages.length ? 'flex-start' : 'center' }}
        onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
        renderItem={({ item, index }) => <MessageBubble message={item} isMine={item.senderId === myUid} colors={colors} index={index} />}
        ListEmptyComponent={
          <View style={{ alignItems: 'center', opacity: 0.6 }}>
            <MessageCircle size={28} color={colors.textSecondary} />
            <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.textSecondary, marginTop: 8 }}>
              {isContestant ? 'No messages yet' : 'Debate hasn\u2019t started'}
            </Text>
          </View>
        }
      />

      {/* ---- Footer: composer (ongoing, contestant) ---- */}
      {/* "I'm Done" now lives in the header's action row (see above), not
          here — one less thing stacked above the keyboard. */}
      {duel.status === 'ongoing' && isContestant ? (
        <View style={{ borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.bg }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: SPACING.sm, paddingHorizontal: SPACING.base, paddingTop: SPACING.sm, paddingBottom: SPACING.base }}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder="Make your case…"
              placeholderTextColor={colors.textSecondary}
              multiline
              style={{ flex: 1, backgroundColor: colors.surface, borderRadius: RADIUS.lg, paddingHorizontal: 14, paddingVertical: 10, color: colors.text, maxHeight: 100, ...TYPOGRAPHY.body }}
            />
            <TouchableOpacity
              onPress={handleSend}
              disabled={!draft.trim()}
              style={[{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', opacity: !draft.trim() ? 0.4 : 1 }, shadow(colors, 'subtle')]}
            >
              <Send size={17} color="#fff" />
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      {/* ---- Footer: jury voting ---- */}
      {duel.status === 'in_jury' ? (
        <View style={[{ padding: SPACING.base, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border }, shadow(colors, 'float')]}>
          <View className="flex-row items-center justify-center" style={{ gap: 4, marginBottom: SPACING.sm }}>
            <Clock size={13} color={colors.tertiary} />
            <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.tertiary }}>{timeLeft(duel.votingDeadline)}</Text>
          </View>

          {/* Live for everyone watching — contestants, voters, and anyone
              who's already voted all see the same real-time split, driven
              straight off the duel doc (see VoteBar's comment above). */}
          <VoteBar
            a={duel.votingMode === 'official_judge' ? (duel.judgeVoteCountA || 0) : (duel.communityVoteCountA || 0)}
            b={duel.votingMode === 'official_judge' ? (duel.judgeVoteCountB || 0) : (duel.communityVoteCountB || 0)}
            labelA={nameA}
            labelB={nameB}
            colors={colors}
            live
          />

          {isContestant ? (
            <View className="flex-row items-center justify-center" style={{ gap: 4 }}>
              <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.textSecondary }}>Waiting on the jury</Text>
              <InfoButton title="Why can't I vote?" message="Contestants can't vote in their own Duel — only other Cinewood users decide the winner." />
            </View>
          ) : displayVote ? (
            // Shown the instant a tap lands (optimisticVote), not after the
            // round-trip — see handleVote.
            <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.success, textAlign: 'center' }}>
              You voted for {displayVote.votedFor === uidA ? nameA : nameB}
            </Text>
          ) : (
            <>
              <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.text, textAlign: 'center', marginBottom: SPACING.sm }}>Who made the better case?</Text>
              <View className="flex-row" style={{ gap: SPACING.sm }}>
                <TouchableOpacity
                  onPress={() => handleVote(uidA)}
                  disabled={!namesReady}
                  style={{ flex: 1, paddingVertical: 11, borderRadius: RADIUS.pill, backgroundColor: colors.primary, alignItems: 'center', opacity: namesReady ? 1 : 0.5 }}
                >
                  {namesReady ? (
                    <Text style={{ ...TYPOGRAPHY.button, color: '#fff' }} numberOfLines={1}>{nameA}</Text>
                  ) : (
                    <View style={{ width: 60, height: 14, borderRadius: 7, backgroundColor: 'rgba(255,255,255,0.4)' }} />
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => handleVote(uidB)}
                  disabled={!namesReady}
                  style={{ flex: 1, paddingVertical: 11, borderRadius: RADIUS.pill, backgroundColor: colors.tertiary, alignItems: 'center', opacity: namesReady ? 1 : 0.5 }}
                >
                  {namesReady ? (
                    <Text style={{ ...TYPOGRAPHY.button, color: '#fff' }} numberOfLines={1}>{nameB}</Text>
                  ) : (
                    <View style={{ width: 60, height: 14, borderRadius: 7, backgroundColor: 'rgba(255,255,255,0.4)' }} />
                  )}
                </TouchableOpacity>
              </View>
            </>
          )}
        </View>
      ) : null}

      {/* ---- Footer: results ---- */}
      {duel.status === 'finished' ? (
        <View style={{ padding: SPACING.base, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border }}>
          {!results ? (
            <ActivityIndicator color={colors.primary} />
          ) : (
            <>
              <View className="flex-row items-center justify-center" style={{ gap: 6 }}>
                {results.result === 'win' ? <Trophy size={15} color={colors.secondary} /> : <Gavel size={15} color={colors.primary} />}
                <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.text }}>
                  {results.result === 'draw' ? "It's a draw" : results.result === 'insufficient_votes' ? 'Not enough votes to decide' : `${results.winnerUid === uidA ? nameA : nameB} wins`}
                </Text>
              </View>
              <VoteBar
                a={results.votingMode === 'official_judge' ? (results.judge?.a ?? 0) : (results.community?.a ?? 0)}
                b={results.votingMode === 'official_judge' ? (results.judge?.b ?? 0) : (results.community?.b ?? 0)}
                labelA={nameA}
                labelB={nameB}
                colors={colors}
              />
              <TouchableOpacity
                onPress={handleShareResult}
                activeOpacity={0.85}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: SPACING.base, paddingVertical: 10, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: colors.border }}
              >
                <Share2 size={14} color={colors.text} />
                <Text style={{ ...TYPOGRAPHY.bodySmallBold, color: colors.text }}>Share this Duel</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      ) : null}

      <ShareDuelModal
        visible={shareModalVisible}
        onClose={() => setShareModalVisible(false)}
        navigation={navigation}
        sender={auth.currentUser}
        duelCard={{ duelId, contentName: duel.contentName, posterUrl: duel.posterUrl, nameA, nameB, status: duel.status }}
      />

      <Modal visible={winModalVisible} transparent animationType="fade" onRequestClose={() => setWinModalVisible(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          {winModalVisible && <Confetti />}
          <View style={[{ width: '100%', maxWidth: 340, borderRadius: 24, padding: 24, alignItems: 'center', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }, shadow(colors, 'float')]}>
            <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: `${colors.secondary}22`, alignItems: 'center', justifyContent: 'center', marginBottom: 14 }}>
              <Trophy size={32} color={colors.secondary} />
            </View>
            <Text style={{ ...TYPOGRAPHY.heading, color: colors.text, textAlign: 'center' }}>You won the Duel! 🎉</Text>
            <Text style={{ ...TYPOGRAPHY.body, color: colors.textSecondary, textAlign: 'center', marginTop: 6 }}>
              The jury has spoken — your take on {duel.contentName} came out on top{myUid === uidA ? ` against ${nameB}` : ` against ${nameA}`}.
            </Text>

            <TouchableOpacity
              onPress={handleShareResult}
              activeOpacity={0.9}
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 20, paddingVertical: 13, borderRadius: RADIUS.pill, backgroundColor: colors.primary, width: '100%' }}
            >
              <Share2 size={15} color="#fff" />
              <Text style={{ ...TYPOGRAPHY.button, color: '#fff' }}>Share your win</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setWinModalVisible(false)} style={{ marginTop: 12, paddingVertical: 6 }}>
              <Text style={{ ...TYPOGRAPHY.bodySmallBold, color: colors.textSecondary }}>Nice, thanks</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}
