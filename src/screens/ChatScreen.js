import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, FlatList, TouchableOpacity, Pressable, StyleSheet,
  Image, Platform, Alert, ActivityIndicator, Modal, Dimensions, AppState,
} from 'react-native';
import { KeyboardAvoidingView, KeyboardEvents } from 'react-native-keyboard-controller';
import { useFocusEffect } from '@react-navigation/native';
import { useHeaderHeight } from '@react-navigation/elements';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, FadeInDown, FadeInUp, FadeOutDown } from 'react-native-reanimated';
import {
  Users, User, MoreVertical, Trash2, Check, CheckCheck, Film, Gamepad2,
  TrendingUp, Image as ImageIcon, Sparkles, BarChart3, Timer, X, CheckCircle2, Circle, Reply,
} from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { auth } from '../services/firebase';
import {
  sendMessage, markChatAsRead, clearChatForUser,
  listenToChat, setActiveChat, sendContentCardMessage, sendDuelCardMessage, setTyping,
  sendGameInviteMessage, sendGuessPosterInviteMessage, sendWouldYouRatherInviteMessage,
  listenToRecentMessages, loadOlderMessages, sendPollMessage, replyPreviewFor,
  deleteMessagesForEveryone, deleteMessagesForMe, setDisappearingMessages,
} from '../services/db';
import { getCachedMessages, setCachedMessages, clearCachedMessages } from '../services/chatCache';
import { setForegroundActiveChatId } from '../services/notifications';
import ChatScreenSkeleton from '../components/ChatScreenSkeleton';
import { useThemeColors } from '../theme/palette';
import { SPACING, RADIUS, shadow, TYPOGRAPHY } from '../theme/tokens';
import ChatContentCard from '../components/ChatContentCard';
import WrappedChatCard from '../components/WrappedChatCard';
import DuelChatCard from '../components/DuelChatCard';
import CfinderShareChatCard from '../components/CfinderShareChatCard';
import HigherLowerGameCard from '../components/HigherLowerGameCard';
import GuessPosterGameCard from '../components/GuessPosterGameCard';
import WouldYouRatherGameCard from '../components/WouldYouRatherGameCard';
import RadialActionWheel from '../components/RadialActionWheel';
import Buttercup from '../components/Buttercup';
import SwipeToReply from '../components/SwipeToReply';
import TypingDots from '../components/TypingDots';
import { listenToUserPresence, isPresenceOnline, presenceActiveLabel } from '../services/presence';
import ReplyQuoteStrip from '../components/ReplyQuoteStrip';
import PollCreateModal from '../components/PollCreateModal';
import ChatComposer from '../components/ChatComposer';
import PollCard from '../components/PollCard';

// Maps a minigame's wheel key to the sender it uses. Every minigame's send
// function has the same signature (chatId, { senderId, senderName,
// senderPhotoURL, otherUserId, otherUserName, otherUserPhoto, replyTo }),
// see sendGameInviteMessage / sendGuessPosterInviteMessage /
// sendWouldYouRatherInviteMessage in db.js, so starting any of them from
// the wheel is just picking which function to call.
const MINIGAMES = [
  { key: 'higher_lower', label: 'Higher or Lower', icon: TrendingUp, send: sendGameInviteMessage },
  { key: 'guess_poster', label: 'Guess the Poster', icon: ImageIcon, send: sendGuessPosterInviteMessage },
  { key: 'would_you_rather', label: 'Would You Rather', icon: Sparkles, send: sendWouldYouRatherInviteMessage },
];

// How many messages the live listener keeps subscribed in real time. Older
// history is fetched in one-shot pages via loadOlderMessages instead of
// being part of this always-on subscription, see the pagination effect
// below for why (Firestore free-tier read economy).
const PAGE_SIZE = 30;

function formatTime(ts) {
  if (!ts?.toDate) return '';
  return ts.toDate().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

// A message whose serverTimestamp() hasn't resolved yet arrives with
// createdAt as null for one brief snapshot (Firestore delivers an
// immediate "pending write" snapshot before the server confirms and
// sends the real Timestamp). ts?.toDate returning falsy in that gap is
// correct; what a caller does with that is the actual decision, see
// displayMessages below, which is the only place order matters. A flat
// 0 fallback here would sort every pending message to the beginning of
// time, which is the exact bug this used to cause: a message you just
// sent flashing in above your last one before snapping to the bottom
// the instant the server confirms it.
function tsMillis(ts, fallback = 0) {
  return ts?.toDate ? ts.toDate().getTime() : fallback;
}

export default function ChatScreen({ navigation, route }) {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { chatId, title, photoURL, isGroup, otherUserId } = route.params || {};
  const user = auth.currentUser;
  const [messages, setMessages] = useState([]); // live window (newest PAGE_SIZE, real-time)
  const [olderMessages, setOlderMessages] = useState([]); // paginated-in history, static once loaded
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreOlder, setHasMoreOlder] = useState(true);
  const [loading, setLoading] = useState(true);
  // Kept false until the initial scrollToEnd actually lands (see the
  // listenToRecentMessages effect below), so the FlatList stays hidden
  // for that one frame instead of flashing the top of the chat before
  // jumping to the bottom, this is what made chats look like they opened
  // a bit high and slid down, like WhatsApp this should just open already
  // at the bottom.
  const [listReady, setListReady] = useState(false);
  // Per-message "sent" state now comes straight from the message doc
  // itself (see the tick/spinner in renderMessage below: `!item.createdAt`
  // means Firestore hasn't resolved this message's serverTimestamp() yet),
  // not from a flag on the composer, so nothing here needs to track how
  // many sends are in flight. Firestore's local listener already echoes a
  // just-sent message into the list right away (pending, createdAt: null),
  // independent of when sendMessage()'s own promise resolves, which is
  // also why a new message can go out immediately without waiting on it.
  const [chatInfo, setChatInfo] = useState(null);
  const [otherPresence, setOtherPresence] = useState(null);
  useEffect(() => {
    if (isGroup || !otherUserId) return;
    const unsub = listenToUserPresence(otherUserId, setOtherPresence);
    return unsub;
  }, [isGroup, otherUserId]);
  const [menuVisible, setMenuVisible] = useState(false);
  const [composerMenuVisible, setComposerMenuVisible] = useState(false);
  const [minigameWheelVisible, setMinigameWheelVisible] = useState(false);
  const [startingGame, setStartingGame] = useState(false);
  const [pollModalVisible, setPollModalVisible] = useState(false);
  const [replyingTo, setReplyingTo] = useState(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [actionSheetMessage, setActionSheetMessage] = useState(null);
  const [actionSheetAnchor, setActionSheetAnchor] = useState(null); // { x, y } of the long-press
  const listRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const oldestDocRef = useRef(null); // pagination cursor, oldest QueryDocumentSnapshot currently loaded
  const hasLoadedOlderRef = useRef(false);
  const lastLiveNewestIdRef = useRef(null);
  // Whether we've already done the one jump-to-bottom for the chat's
  // first load. Entering a chat should land already at the newest
  // message, not visibly scroll down to it, only messages that arrive
  // WHILE the screen is open should animate into view.
  const hasDoneInitialScrollRef = useRef(false);

  // Going with react-native-keyboard-controller here instead of another
  // homemade attempt. The "let Android's adjustResize handle it alone"
  // version was correctly positioned but had no real animation to offer,
  // Android's native window resize isn't something plain JS can hook an
  // animation onto. This library replaces that entirely: it drives the
  // padding from the OS's own IME inset animation callback frame-by-frame
  // (real native module, not a JS event listener), so it's both smooth
  // AND correct, including right after backgrounding, since it reads the
  // actual current keyboard state on remount rather than only reacting to
  // transition events that Android doesn't always deliver while
  // backgrounded.
  //
  // IMPORTANT, this only works with android:softwareKeyboardLayoutMode
  // (app.json → android.softwareKeyboardLayoutMode) set to "pan", not
  // "resize". With adjustResize still active, Android would shrink the
  // window itself AND this library would pad for the same keyboard on top
  // of that, the exact double-compensation bug from every earlier
  // attempt, just via a fancier mechanism. This library is meant to fully
  // replace adjustResize, not sit on top of it. It also needs a
  // <KeyboardProvider> wrapping the app root (App.js/index.js) and a
  // native rebuild, it's a real native module, so it won't work in Expo
  // Go, only in a dev client / EAS build.
  const headerHeight = useHeaderHeight();

  // The keyboard rising used to cover the newest message rather than
  // making room for it, since the composer now moves in perfect sync
  // with the keyboard, the one thing it doesn't do on its own is pull the
  // message list along with it. Scrolling to the end once the keyboard
  // has finished opening is what keeps the last message sitting right
  // above the composer instead of hidden behind it.
  useEffect(() => {
    const sub = KeyboardEvents.addListener('keyboardDidShow', () => {
      // The keyboard-controller animation has already finished by the time
      // this event fires. Starting a second JS-driven scroll animation here
      // competes with the final layout pass and causes the composer/list to
      // hitch. Preserve the same end position with one native jump instead.
      requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: false }));
    });
    return () => sub.remove();
  }, []);

  const goToProfile = () => {
    if (isGroup || !otherUserId) return;
    Haptics.selectionAsync();
    navigation.navigate('PublicProfile', { userId: otherUserId, userName: title });
  };

  // Reset pagination bookkeeping whenever the chat itself changes (screen
  // reuse across navigations to different chats).
  useEffect(() => {
    setOlderMessages([]);
    setHasMoreOlder(true);
    hasLoadedOlderRef.current = false;
    oldestDocRef.current = null;
    lastLiveNewestIdRef.current = null;
    hasDoneInitialScrollRef.current = false;
    setListReady(false);
  }, [chatId]);

  // FlatList fires onStartReached/onScroll once on its own right at mount,
  // before anything has actually been scrolled, since the list starts at
  // offset 0, which is trivially "the start" of the content. That used to
  // kick off a real (if short) loadOlderMessages call on every chat open,
  // which showed the header's loading spinner for a moment, this pushed
  // the newest message down, then back up once it finished. canLoadOlderRef
  // just ignores that opening-mount fire; a few hundred ms later, any
  // onStartReached is a real one from the person actually scrolling up.
  const canLoadOlderRef = useRef(false);
  useEffect(() => {
    canLoadOlderRef.current = false;
    const t = setTimeout(() => { canLoadOlderRef.current = true; }, 400);
    return () => clearTimeout(t);
  }, [chatId]);

  useLayoutEffect(() => {
    if (selectMode) {
      navigation.setOptions({
        headerTitle: () => (
          <Text style={{ ...TYPOGRAPHY.titleSmall, color: colors.text }}>
            {selectedIds.size} selected
          </Text>
        ),
        headerRight: () => (
          <TouchableOpacity
            onPress={handleBulkDelete}
            disabled={selectedIds.size === 0}
            style={{ padding: 6, opacity: selectedIds.size === 0 ? 0.4 : 1 }}
          >
            <Trash2 size={20} color={colors.lost} />
          </TouchableOpacity>
        ),
        headerLeft: () => (
          <TouchableOpacity onPress={exitSelectMode} style={{ padding: 6 }}>
            <X size={20} color={colors.textSecondary} />
          </TouchableOpacity>
        ),
      });
      return;
    }
    const online = !isGroup && isPresenceOnline(otherPresence);
    const activeLabel = !isGroup ? presenceActiveLabel(otherPresence) : null;
    navigation.setOptions({
      headerLeft: undefined,
      headerTitle: () => (
        <TouchableOpacity
          style={{ flexDirection: 'row', alignItems: 'center' }}
          onPress={goToProfile}
          disabled={isGroup || !otherUserId}
          activeOpacity={isGroup || !otherUserId ? 1 : 0.6}
        >
          <View>
            {photoURL ? (
              <Image source={{ uri: photoURL }} style={styles.headerAvatar} />
            ) : (
              <View style={[styles.headerAvatar, styles.headerAvatarFallback, { backgroundColor: `${colors.primary}33` }]}>
                {isGroup ? <Users size={16} color={colors.text} /> : <User size={16} color={colors.text} />}
              </View>
            )}
            {online && (
              <View style={[styles.headerOnlineDot, { backgroundColor: '#3DD16F', borderColor: colors.surface }]} />
            )}
          </View>
          <View style={{ marginLeft: SPACING.sm, flexShrink: 1 }}>
            <Text style={{ ...TYPOGRAPHY.titleSmall, color: colors.text }} numberOfLines={1}>
              {title}
            </Text>
            {activeLabel && (
              <Text style={{ ...TYPOGRAPHY.caption, color: online ? '#3DD16F' : colors.textSecondary, fontSize: 12 }} numberOfLines={1}>
                {activeLabel}
              </Text>
            )}
          </View>
        </TouchableOpacity>
      ),
      headerRight: () => (
        <TouchableOpacity onPress={() => setMenuVisible(true)} style={{ padding: 6 }}>
          <MoreVertical size={20} color={colors.textSecondary} />
        </TouchableOpacity>
      ),
    });
  }, [navigation, title, photoURL, isGroup, otherUserId, colors, selectMode, selectedIds, otherPresence]);

  // Real-time window of the newest PAGE_SIZE messages. When a message that
  // was in this window disappears from a new snapshot, we can't always tell
  // "aged out because something newer arrived" apart from "was deleted",
  // but a genuine rollover can only happen once the window is already at
  // full capacity, so that's the only case where a missing-and-older
  // message gets folded into olderMessages instead of just vanishing. Any
  // other disappearance (window not full, or not older than the new floor)
  // is treated as a real delete and simply isn't re-added.
  // Cache-then-listen (see services/chatCache.js): paints the last known
  // messages the instant the screen mounts, before listenToRecentMessages'
  // onSnapshot below has had a chance to complete its network round trip.
  // Without this, re-opening a chat you were just in re-shows a loading
  // spinner every single time, the RN Firestore SDK used here has no
  // built-in disk persistence (see services/firebase.js) to fall back on.
  useEffect(() => {
    let cancelled = false;
    getCachedMessages(chatId).then((cached) => {
      if (cancelled || !cached || !cached.length) return;
      setMessages((prev) => (prev.length ? prev : cached));
      setLoading((prevLoading) => (prevLoading ? false : prevLoading));
    });
    return () => { cancelled = true; };
  }, [chatId]);

  useEffect(() => {
    const unsub = listenToRecentMessages(chatId, PAGE_SIZE, (list, docs) => {
      setMessages((prevLive) => {
        const newIds = new Set(list.map((m) => m.id));
        const wasFull = prevLive.length >= PAGE_SIZE;
        const stillFull = list.length >= PAGE_SIZE;
        if (wasFull && stillFull) {
          const newFloorMs = list.length ? tsMillis(list[0].createdAt) : Infinity;
          const rolledOut = prevLive.filter((m) => !newIds.has(m.id) && tsMillis(m.createdAt) < newFloorMs);
          if (rolledOut.length) {
            setOlderMessages((prevOlder) => {
              const seen = new Set(prevOlder.map((m) => m.id));
              const toAdd = rolledOut.filter((m) => !seen.has(m.id));
              return toAdd.length
                ? [...toAdd, ...prevOlder].sort((a, b) => tsMillis(a.createdAt) - tsMillis(b.createdAt))
                : prevOlder;
            });
          }
        }
        return list;
      });
      if (list.length) setCachedMessages(chatId, list);
      if (docs.length && !hasLoadedOlderRef.current) {
        oldestDocRef.current = docs[0];
      }
      setLoading(false);
      const newestId = list.length ? list[list.length - 1].id : null;
      if (!newestId) {
        // A brand new, empty chat: nothing to scroll to, just show it.
        if (!hasDoneInitialScrollRef.current) {
          hasDoneInitialScrollRef.current = true;
          setListReady(true);
        }
      } else if (newestId !== lastLiveNewestIdRef.current) {
        lastLiveNewestIdRef.current = newestId;
        // First time this chat's messages land, jump straight to the
        // bottom with no animation, the chat should already be sitting
        // at the newest message when you open it, not visibly scroll
        // down to it. Only messages that arrive after that (a genuinely
        // new incoming/outgoing message) should animate into view.
        const isInitialLoad = !hasDoneInitialScrollRef.current;
        hasDoneInitialScrollRef.current = true;
        requestAnimationFrame(() => {
          listRef.current?.scrollToEnd({ animated: !isInitialLoad });
          // Kept invisible (see listReady below) until this lands, so
          // the chat appears already sitting at the bottom instead of
          // visibly jumping there a frame after you can see it.
          if (isInitialLoad) setListReady(true);
        });
      }
    });
    return unsub;
  }, [chatId]);

  useEffect(() => {
    const unsub = listenToChat(chatId, setChatInfo);
    return unsub;
  }, [chatId]);

  useEffect(() => {
    if (user) markChatAsRead(chatId, user.uid);
  }, [chatId, messages.length]);

  // Presence, while this screen is focused, mark this chat as "active" for
  // the current user so sendMessage skips notifying them for it. Cleared on
  // blur/unmount so notifications resume once they leave.
  useFocusEffect(
    useCallback(() => {
      if (user) setActiveChat(user.uid, chatId);
      // Synchronous local mirror (no network round trip), see
      // services/notifications.js for why this exists alongside the
      // Firestore-backed setActiveChat above.
      setForegroundActiveChatId(chatId);
      return () => {
        if (user) {
          setActiveChat(user.uid, null);
          setTyping(chatId, user.uid, false);
        }
        setForegroundActiveChatId(null);
        clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = null;
      };
    }, [chatId, user?.uid])
  );

  // Belt-and-braces for the presence clear above: when the screen loses
  // React Navigation focus (blur), the cleanup's setActiveChat(null) write
  // is async, and if the user closes/kills the app right as they leave the
  // chat, the OS can end the process before that write lands, leaving
  // activeChatId stuck on this chat forever and silently suppressing all
  // future push notifications for it. Also clear on AppState leaving
  // 'active' while this screen is focused, which fires synchronously
  // before backgrounding and doesn't depend on a navigation transition.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') {
        setForegroundActiveChatId(null);
        if (user) setActiveChat(user.uid, null);
      } else {
        setForegroundActiveChatId(chatId);
      }
    });
    return () => sub.remove();
  }, [user?.uid]);

  // Tab bar visibility while this screen is focused is now handled
  // declaratively in navigation/BottomTabBar.js (it hides itself whenever
  // the deepest active route is 'Chat', derived fresh from navigation
  // state on every render). That replaces the old imperative
  // setOptions({tabBarStyle}) pair that used to live here, it only ever
  // worked with bottom-tabs' own built-in rendering, and silently did
  // nothing once the tab bar became a custom component (material-top-
  // tabs' tabBar prop ignores tabBarStyle entirely), which was the actual
  // cause of the tab bar not hiding / getting stuck. Nothing left to do
  // here for it.

  // A title attached from AttachContentScreen comes back as a route param
  // (React Navigation's standard "return a value" trick, since screens don't
  // have real return values). Consume it once, then clear it. The
  // watchlist's multi-select can hand back an array instead of one card
  // (attaching several titles at once), so send each in turn.
  useEffect(() => {
    const attached = route.params?.attachedContent;
    if (!attached || !user) return;
    navigation.setParams({ attachedContent: undefined });
    const cards = Array.isArray(attached) ? attached : [attached];
    (async () => {
      try {
        for (const card of cards) {
          await sendContentCardMessage(chatId, {
            senderId: user.uid,
            senderName: user.displayName || 'Someone',
            senderPhotoURL: user.photoURL || null,
            card,
            replyTo: replyingTo,
          });
        }
        setReplyingTo(null);
      } catch (err) {
        Alert.alert("Couldn't attach that", err.message);
      }
    })();
  }, [route.params?.attachedContent]);

  // Same round-trip, for a Duel shared via ShareDuelModal.
  useEffect(() => {
    const attached = route.params?.attachedDuel;
    if (!attached || !user) return;
    navigation.setParams({ attachedDuel: undefined });
    (async () => {
      try {
        await sendDuelCardMessage(chatId, {
          senderId: user.uid,
          senderName: user.displayName || 'Someone',
          senderPhotoURL: user.photoURL || null,
          duelCard: attached,
          replyTo: replyingTo,
        });
        setReplyingTo(null);
      } catch (err) {
        Alert.alert("Couldn't share that duel", err.message);
      }
    })();
  }, [route.params?.attachedDuel]);

  const displayMessages = useMemo(() => {
    const map = new Map();
    olderMessages.forEach((m) => map.set(m.id, m));
    messages.forEach((m) => map.set(m.id, m)); // live copy wins on overlap
    const all = Array.from(map.values()).filter((m) => !(m.deletedFor || []).includes(user?.uid));
    // One "now" captured for this whole sort pass, not computed fresh
    // inside the comparator, Array.sort calls its comparator more than
    // once per pair, and Date.now() changing between those calls would
    // make the sort itself unstable. A pending message (no resolved
    // server timestamp yet) sorts as "just now", the newest thing,
    // where a message you just sent belongs, instead of the old 0
    // fallback, which put it before the beginning of time until the
    // server confirmed it.
    const now = Date.now();
    all.sort((a, b) => tsMillis(a.createdAt, now) - tsMillis(b.createdAt, now));
    return all;
  }, [olderMessages, messages, user?.uid]);

  const messagesById = useMemo(() => new Map(displayMessages.map((m) => [m.id, m])), [displayMessages]);

  // Which messages get the entrance animation (fade in while rising up
  // into place from below, near the composer, FadeInDown, despite the
  // name, is the one that enters *from* down; FadeInUp enters from
  // above, which was backwards from what a chat message should do),
  // everything already on screen the first time this chat renders should just be there, the way Instagram doesn't
  // replay an entrance for your whole history every time you open a
  // thread. Only a message that arrives *while you're looking* (sent by
  // you, or received live) should visibly arrive. seenMessageIdsRef is
  // the record of "already shown once, don't animate again", it's a
  // ref specifically so adding to it never itself triggers a re-render.
  const seenMessageIdsRef = useRef(new Set());
  const hasInitializedSeenRef = useRef(false);
  useEffect(() => {
    if (!hasInitializedSeenRef.current && displayMessages.length > 0) {
      displayMessages.forEach((m) => seenMessageIdsRef.current.add(m.id));
      hasInitializedSeenRef.current = true;
    }
  }, [displayMessages]);

  const handleLoadOlder = useCallback(async () => {
    if (loadingOlder || !hasMoreOlder || !oldestDocRef.current) return;
    if (!canLoadOlderRef.current) return;
    // Fewer messages than a full live window means `messages` already IS
    // the whole chat, there's nothing older to fetch. Skipping the round
    // trip here (instead of just letting it return empty) is what keeps
    // a short, newly-started chat from ever showing that header spinner.
    if (messages.length < PAGE_SIZE) return;
    setLoadingOlder(true);
    try {
      const { messages: older, docs, hasMore } = await loadOlderMessages(chatId, oldestDocRef.current, PAGE_SIZE);
      if (older.length) {
        setOlderMessages((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          const toAdd = older.filter((m) => !seen.has(m.id));
          return [...toAdd, ...prev];
        });
        hasLoadedOlderRef.current = true;
        oldestDocRef.current = docs[0];
      }
      setHasMoreOlder(hasMore);
    } catch (err) {
      console.warn('Failed to load older messages:', err.message);
    } finally {
      setLoadingOlder(false);
    }
  }, [chatId, loadingOlder, hasMoreOlder, messages.length]);

  const handleScroll = (e) => {
    if (e.nativeEvent.contentOffset.y < 80) handleLoadOlder();
  };

  // Per-user clear (WhatsApp's "Delete chat", not "Delete for everyone"),
  // clearChatForUser only hides/marks messages for the person who tapped
  // this, so the other participant's copy of the conversation is
  // untouched. See clearChatForUser's own doc comment in services/db.js.
  const handleClearChat = async () => {
    setMenuVisible(false);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    if (!user) return;
    await clearChatForUser(chatId, user.uid);
    clearCachedMessages(chatId);
    setMessages([]);
    setOlderMessages([]);
  };

  const disappearingOn = chatInfo?.disappearingMessages?.enabled !== false;
  const handleToggleDisappearing = async () => {
    Haptics.selectionAsync();
    try {
      await setDisappearingMessages(chatId, !disappearingOn, 7);
    } catch (err) {
      Alert.alert("Couldn't update setting", err.message);
    }
  };

  const handleSend = useCallback(async (trimmed) => {
    // No gate on a prior send here on purpose, ChatComposer clears its
    // local draft before calling this, so the button is already disabled
    // against a second tap on the exact same message. A *new* message,
    // typed while the previous one is still in flight, can still go out
    // immediately; its own bubble shows a spinner until Firestore confirms.
    if (!trimmed || !user) return;
    const outgoingReplyTo = replyingTo;
    setReplyingTo(null);
    clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = null;
    setTyping(chatId, user.uid, false);
    try {
      await sendMessage(chatId, {
        senderId: user.uid,
        senderName: user.displayName || 'Someone',
        senderPhotoURL: user.photoURL || null,
        text: trimmed,
        replyTo: outgoingReplyTo,
      });
    } catch (err) {
      Alert.alert("Couldn't send message", err.message);
    }
  }, [chatId, replyingTo, user]);

  const handleSendPoll = async ({ question, options }) => {
    if (!user) return;
    try {
      await sendPollMessage(chatId, {
        senderId: user.uid,
        senderName: user.displayName || 'Someone',
        senderPhotoURL: user.photoURL || null,
        question,
        options,
        replyTo: replyingTo,
      });
      setReplyingTo(null);
    } catch (err) {
      Alert.alert("Couldn't send poll", err.message);
      throw err;
    }
  };

  // Marks typing=true right away, then auto-clears it after a short pause in
  // keystrokes, no need to catch every possible way of "stopping typing"
  // since setTyping's own timestamp also just goes stale after a few seconds.
  const handleTypingChange = useCallback((value) => {
    if (!user) return;
    if (value.trim()) {
      if (!typingTimeoutRef.current) setTyping(chatId, user.uid, true);
      clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = setTimeout(() => {
        typingTimeoutRef.current = null;
        setTyping(chatId, user.uid, false);
      }, 2500);
    } else {
      clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
      setTyping(chatId, user.uid, false);
    }
  }, [chatId, user]);

  const TYPING_STALE_MS = 6000;
  // "Seen Xm ago", only for the very last message, and only when it's
  // mine and the other person's lastRead (see markChatAsRead in
  // services/db.js, stamped whenever they open this chat) is at or after
  // it. chatInfo.lastRead is per-chat, not app-wide presence, someone
  // can be "Active now" elsewhere in the app without having opened this
  // specific conversation, so this deliberately doesn't reuse
  // presenceActiveLabel for it.
  const seenLabel = (() => {
    if (isGroup || !otherUserId || displayMessages.length === 0) return null;
    const last = displayMessages[displayMessages.length - 1];
    if (last.senderId !== user?.uid) return null;
    const otherLastRead = chatInfo?.lastRead?.[otherUserId];
    if (!otherLastRead?.toDate) return null;
    if (otherLastRead.toDate().getTime() < tsMillis(last.createdAt, Date.now())) return null;
    const diffMs = Date.now() - otherLastRead.toDate().getTime();
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'Seen just now';
    if (mins < 60) return `Seen ${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `Seen ${hrs}h ago`;
    return `Seen ${Math.floor(hrs / 24)}d ago`;
  })();

  const typingNames = Object.entries(chatInfo?.typing || {})
    .filter(([uid, ts]) => uid !== user?.uid && ts?.toDate && Date.now() - ts.toDate().getTime() < TYPING_STALE_MS)
    .map(([uid]) => chatInfo?.members?.[uid]?.name?.split(' ')[0] || 'Someone');
  const typingLabel =
    typingNames.length === 0 ? null :
    typingNames.length === 1 ? `${typingNames[0]} is typing…` :
    `${typingNames.join(', ')} are typing…`;

  // The "+" button opens a small menu (attach a title / poll / start a game)
  // instead of jumping straight to AttachContentScreen, now that there are
  // several things it can do.
  const handleOpenComposerMenu = useCallback(() => {
    Haptics.selectionAsync();
    setComposerMenuVisible(true);
  }, []);

  const handleAttach = () => {
    setComposerMenuVisible(false);
    navigation.navigate('AttachContent', { chatId });
  };

  const handleOpenPoll = () => {
    setComposerMenuVisible(false);
    setPollModalVisible(true);
  };

  // Minigames are 1:1 only, a "shared content pool between two people"
  // doesn't map cleanly onto a group's mixed history, so the menu option
  // itself is hidden for group chats (see below). "+"  -> Minigames opens
  // the radial wheel; picking a wedge calls that game's own send function.
  const handleOpenMinigames = () => {
    setComposerMenuVisible(false);
    Haptics.selectionAsync();
    setMinigameWheelVisible(true);
  };

  const handleSelectMinigame = async (gameKey) => {
    const game = MINIGAMES.find((g) => g.key === gameKey);
    if (!user || !otherUserId || !game || startingGame) return;
    setStartingGame(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await game.send(chatId, {
        senderId: user.uid,
        senderName: user.displayName || 'Someone',
        senderPhotoURL: user.photoURL || null,
        otherUserId,
        otherUserName: title,
        otherUserPhoto: photoURL || null,
        replyTo: replyingTo,
      });
      setReplyingTo(null);
    } catch (err) {
      Alert.alert("Couldn't start the game", err.message);
    } finally {
      setStartingGame(false);
    }
  };

  // --- Reply ---------------------------------------------------------------
  const handleReply = (message) => {
    Haptics.selectionAsync();
    setReplyingTo(message);
  };
  const cancelReply = () => setReplyingTo(null);

  const scrollToMessage = (messageId) => {
    const idx = displayMessages.findIndex((m) => m.id === messageId);
    if (idx === -1) return; // not currently loaded (older than what's paginated in)
    try {
      listRef.current?.scrollToIndex({ index: idx, viewPosition: 0.4, animated: true });
    } catch (e) { /* handled by onScrollToIndexFailed */ }
    setHighlightedMessageId(messageId);
    setTimeout(() => setHighlightedMessageId((cur) => (cur === messageId ? null : cur)), 1400);
  };

  // --- Delete / unsend / multi-select ---------------------------------------
  const toggleSelect = (id) => {
    Haptics.selectionAsync();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  const handleLongPressMessage = (item, event) => {
    if (item.type === 'system') return;
    if (selectMode) { toggleSelect(item.id); return; }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const { pageX, pageY } = event.nativeEvent;
    setActionSheetAnchor({ x: pageX, y: pageY });
    setActionSheetMessage(item);
  };

  const closeActionSheet = () => {
    setActionSheetMessage(null);
    setActionSheetAnchor(null);
  };

  const handleDeleteForEveryone = async (msg) => {
    closeActionSheet();
    try {
      await deleteMessagesForEveryone(chatId, [msg.id]);
    } catch (err) {
      Alert.alert("Couldn't delete", err.message);
    }
  };

  const handleDeleteForMe = async (msg) => {
    closeActionSheet();
    try {
      await deleteMessagesForMe(chatId, [msg.id], user.uid);
    } catch (err) {
      Alert.alert("Couldn't delete", err.message);
    }
  };

  const handleEnterSelectMode = (msg) => {
    closeActionSheet();
    setSelectMode(true);
    setSelectedIds(new Set([msg.id]));
  };

  const handleBulkDelete = () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    const mineIds = ids.filter((id) => messagesById.get(id)?.senderId === user.uid);
    const theirsIds = ids.filter((id) => messagesById.get(id)?.senderId !== user.uid);
    Alert.alert(
      'Delete messages',
      `Delete ${ids.length} message${ids.length === 1 ? '' : 's'}? Your own messages are removed for everyone; others' are removed just for you.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete', style: 'destructive', onPress: async () => {
            try {
              if (mineIds.length) await deleteMessagesForEveryone(chatId, mineIds);
              if (theirsIds.length) await deleteMessagesForMe(chatId, theirsIds, user.uid);
            } catch (err) {
              Alert.alert("Couldn't delete", err.message);
            } finally {
              exitSelectMode();
            }
          },
        },
      ]
    );
  };

  const renderMessage = ({ item, index }) => {
    if (item.type === 'system') {
      const isNewArrival = hasInitializedSeenRef.current && !seenMessageIdsRef.current.has(item.id);
      if (isNewArrival) seenMessageIdsRef.current.add(item.id);
      return (
        <Animated.View entering={isNewArrival ? FadeInDown.duration(220).easing(Easing.out(Easing.cubic)) : undefined} style={styles.systemRow}>
          <Text style={[styles.systemText, { color: colors.textSecondary, backgroundColor: colors.surface }]}>{item.text}</Text>
        </Animated.View>
      );
    }

    const isMine = item.senderId === user.uid;
    const prev = displayMessages[index - 1];
    const showSenderName = isGroup && !isMine && (!prev || prev.senderId !== item.senderId);

    // Seen only has a clear meaning in a 1-on-1 chat, "seen by the other
    // person", compared against their lastRead timestamp on the chat doc.
    // Group chats just get a plain "sent" tick, no seen distinction.
    const otherLastRead = !isGroup && otherUserId ? chatInfo?.lastRead?.[otherUserId] : null;
    const isSeen = isMine && otherLastRead?.toDate && item.createdAt?.toDate
      && otherLastRead.toDate().getTime() >= item.createdAt.toDate().getTime();

    const replyStrip = item.replyTo ? (
      <ReplyQuoteStrip
        replyTo={item.replyTo}
        mode="bubble"
        isMine={isMine}
        colors={colors}
        onPress={() => scrollToMessage(item.replyTo.messageId)}
      />
    ) : null;

    let content;

    if (item.type === 'content_card') {
      content = (
        <View style={styles.messageRowCard}>
          {showSenderName && <Text style={[styles.senderNameAboveCard, { color: colors.primary }]}>{item.senderName}</Text>}
          {replyStrip}
          <ChatContentCard
            message={item}
            currentUser={user}
            chatId={chatId}
            memberIds={chatInfo?.memberIds || []}
            memberNames={Object.fromEntries(
              Object.entries(chatInfo?.members || {}).map(([id, m]) => [id, m.name])
            )}
            navigation={navigation}
            refreshSignal={displayMessages.length}
          />
        </View>
      );
    } else if (item.type === 'poll') {
      content = (
        <View style={[styles.messageRow, isMine ? styles.messageRowMine : styles.messageRowTheirs]}>
          <View style={{ maxWidth: '80%' }}>
            {showSenderName && <Text style={[styles.senderNameAboveCard, { color: colors.primary }]}>{item.senderName}</Text>}
            {replyStrip}
            <PollCard message={item} chatId={chatId} currentUser={user} colors={colors} isMine={isMine} />
          </View>
        </View>
      );
    } else if (item.type === 'wrapped') {
      content = (
        <View style={styles.messageRowCard}>
          {showSenderName && <Text style={[styles.senderNameAboveCard, { color: colors.primary }]}>{item.senderName}</Text>}
          {replyStrip}
          <WrappedChatCard message={item} currentUser={user} navigation={navigation} />
        </View>
      );
    } else if (item.type === 'duel_card') {
      content = (
        <View style={styles.messageRowCard}>
          {showSenderName && <Text style={[styles.senderNameAboveCard, { color: colors.primary }]}>{item.senderName}</Text>}
          {replyStrip}
          <DuelChatCard message={item} navigation={navigation} />
        </View>
      );
    } else if (item.type === 'cfinder_share') {
      content = (
        <View style={styles.messageRowCard}>
          {showSenderName && <Text style={[styles.senderNameAboveCard, { color: colors.primary }]}>{item.senderName}</Text>}
          {replyStrip}
          <CfinderShareChatCard message={item} navigation={navigation} />
        </View>
      );
    } else if (item.type === 'game_invite') {
      // gameType picks which game's card renders this invite/board, every
      // minigame message shares the same 'game_invite' envelope (see
      // MINIGAMES above), so this is the one spot that needs to know about
      // all of them.
      const GameCard = item.gameType === 'guess_poster' ? GuessPosterGameCard
        : item.gameType === 'would_you_rather' ? WouldYouRatherGameCard
        : HigherLowerGameCard;
      content = (
        <View style={styles.messageRowCard}>
          {showSenderName && <Text style={[styles.senderNameAboveCard, { color: colors.primary }]}>{item.senderName}</Text>}
          {replyStrip}
          <GameCard message={item} currentUser={user} chatId={chatId} />
        </View>
      );
    } else {
      content = (
        <View style={[styles.messageRow, isMine ? styles.messageRowMine : styles.messageRowTheirs]}>
          <View
            style={[
              styles.bubble,
              isMine
                ? { backgroundColor: colors.primary, borderBottomRightRadius: 6 }
                : { backgroundColor: colors.surface, borderBottomLeftRadius: 6 },
            ]}
          >
            {showSenderName && <Text style={[styles.senderName, { color: colors.primary }]}>{item.senderName}</Text>}
            {replyStrip}
            <ExpandableMessageText
              text={item.text}
              textStyle={[isMine ? styles.bubbleTextMine : styles.bubbleTextTheirs, !isMine && { color: colors.text }]}
              linkColor={isMine ? 'rgba(255,255,255,0.85)' : colors.primary}
            />
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 3, marginTop: 2 }}>
              <Text
                style={[
                  styles.timestamp,
                  { marginTop: 0 },
                  isMine ? { color: 'rgba(255,255,255,0.7)' } : { color: colors.textSecondary },
                ]}
              >
                {formatTime(item.createdAt)}
              </Text>
              {isMine && item.createdAt ? (
                // No spinner for the brief pending window before createdAt
                // lands (removed per request), the message itself already
                // appears instantly; nothing renders in this slot until
                // there's a real checkmark to show.
                isSeen
                  ? <CheckCheck size={13} color="#FFFFFF" />
                  : <Check size={13} color="rgba(255,255,255,0.6)" />
              ) : null}
            </View>
          </View>
        </View>
      );
    }

    const isHighlighted = item.id === highlightedMessageId;
    const isSelected = selectedIds.has(item.id);

    // Only a message that arrives while this screen is open gets the
    // entrance motion, history loaded on open, and older pages loaded by
    // scrolling up, are marked "seen" without ever animating (see
    // seenMessageIdsRef above). Checked and marked in the same pass so a
    // re-render of the same item never replays it.
    const isNewArrival = hasInitializedSeenRef.current && !seenMessageIdsRef.current.has(item.id);
    if (isNewArrival) seenMessageIdsRef.current.add(item.id);

    return (
      <Animated.View
        entering={isNewArrival ? FadeInDown.duration(220).easing(Easing.out(Easing.cubic)) : undefined}
        style={[styles.selectableRow, isHighlighted && { backgroundColor: `${colors.primary}18`, borderRadius: RADIUS.md }]}
      >
        {selectMode && (
          <TouchableOpacity onPress={() => toggleSelect(item.id)} style={styles.selectCircle} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            {isSelected
              ? <CheckCircle2 size={20} color={colors.primary} />
              : <Circle size={20} color={colors.textSecondary} />}
          </TouchableOpacity>
        )}
        <View style={{ flex: 1 }}>
          <SwipeToReply onReply={() => handleReply(item)} color={colors.textSecondary} disabled={selectMode}>
            <Pressable
              onLongPress={(e) => handleLongPressMessage(item, e)}
              onPress={() => { if (selectMode) toggleSelect(item.id); }}
            >
              {content}
            </Pressable>
          </SwipeToReply>
        </View>
      </Animated.View>
    );
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.bg }]}
      behavior="padding"
      keyboardVerticalOffset={headerHeight * 0.75}
    >
      {loading ? (
        <ChatScreenSkeleton />
      ) : (
        <FlatList
          ref={listRef}
          style={{ opacity: listReady ? 1 : 0 }}
          data={displayMessages}
          keyExtractor={(item) => item.id}
          renderItem={renderMessage}
          contentContainerStyle={{ padding: SPACING.base, paddingBottom: SPACING.lg }}
          maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
          initialNumToRender={12}
          maxToRenderPerBatch={8}
          updateCellsBatchingPeriod={35}
          windowSize={9}
          keyboardShouldPersistTaps="handled"
          onStartReached={handleLoadOlder}
          onStartReachedThreshold={0.5}
          onScroll={handleScroll}
          scrollEventThrottle={100}
          onScrollToIndexFailed={(info) => {
            setTimeout(() => {
              try {
                listRef.current?.scrollToIndex({ index: Math.min(info.index, displayMessages.length - 1), animated: true });
              } catch (e) { /* no-op */ }
            }, 120);
          }}
          ListHeaderComponent={loadingOlder ? (
            <View style={{ paddingVertical: 10 }}>
              <ActivityIndicator size="small" color={colors.primary} />
            </View>
          ) : null}
          ListFooterComponent={seenLabel ? (
            <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, textAlign: 'right', marginTop: 4, fontSize: 11 }}>
              {seenLabel}
            </Text>
          ) : null}
          ListEmptyComponent={
            <View style={{ alignItems: 'center', marginTop: SPACING.xl }}>
              <Buttercup size={64} pose="sleepy" />
              <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: SPACING.sm }}>
                Say hello, or attach something to talk about 👋
              </Text>
            </View>
          }
        />
      )}

      {typingLabel && (
        <Animated.View
          entering={FadeInUp.duration(170).easing(Easing.out(Easing.cubic))}
          exiting={FadeOutDown.duration(130).easing(Easing.in(Easing.cubic))}
          style={styles.typingRow}
        >
          <TypingDots />
        </Animated.View>
      )}

      {replyingTo && (
        <Animated.View
          key={replyingTo.id}
          entering={FadeInUp.duration(180).easing(Easing.out(Easing.cubic))}
          exiting={FadeOutDown.duration(140).easing(Easing.in(Easing.cubic))}
          style={{ paddingHorizontal: SPACING.base, paddingTop: 6, backgroundColor: colors.surface }}
        >
          <ReplyQuoteStrip
            replyTo={{
              senderName: replyingTo.senderId === user?.uid ? 'Yourself' : replyingTo.senderName,
              preview: replyPreviewFor(replyingTo),
            }}
            mode="compose"
            colors={colors}
            onCancel={cancelReply}
          />
        </Animated.View>
      )}

      <ChatComposer
        key={chatId}
        colors={colors}
        bottomInset={insets.bottom}
        onSend={handleSend}
        onTypingChange={handleTypingChange}
        onOpenComposerMenu={handleOpenComposerMenu}
      />

      <ChatMenu
        visible={menuVisible}
        onClose={() => setMenuVisible(false)}
        onClearChat={handleClearChat}
        disappearingOn={disappearingOn}
        onToggleDisappearing={handleToggleDisappearing}
        colors={colors}
      />
      <ComposerMenu
        visible={composerMenuVisible}
        onClose={() => setComposerMenuVisible(false)}
        onAttach={handleAttach}
        onPoll={handleOpenPoll}
        onMinigames={!isGroup && otherUserId ? handleOpenMinigames : null}
        colors={colors}
      />
      <RadialActionWheel
        visible={minigameWheelVisible}
        title="Choose a minigame"
        options={MINIGAMES}
        onSelect={handleSelectMinigame}
        onClose={() => setMinigameWheelVisible(false)}
      />
      <PollCreateModal
        visible={pollModalVisible}
        onClose={() => setPollModalVisible(false)}
        onSubmit={handleSendPoll}
        colors={colors}
      />
      <MessageActionSheet
        message={actionSheetMessage}
        anchor={actionSheetAnchor}
        currentUserId={user?.uid}
        onClose={closeActionSheet}
        onReply={(msg) => { closeActionSheet(); handleReply(msg); }}
        onDeleteForEveryone={handleDeleteForEveryone}
        onDeleteForMe={handleDeleteForMe}
        onSelect={handleEnterSelectMode}
        colors={colors}
        insets={insets}
      />
    </KeyboardAvoidingView>
  );
}

// Long-press action sheet for a single message, Reply, Delete for
// everyone (own messages only), Delete for me, Select multiple. Renders as
// a small floating popup anchored to the exact point that was pressed
// (WhatsApp-style), not a bottom sheet, clamped to stay fully on screen
// and flipped above the touch point if there isn't room below it (e.g. a
// long-press near the composer).
const ACTION_MENU_WIDTH = 210;
const ACTION_MENU_ROW_HEIGHT = 46;

function MessageActionSheet({ message, anchor, currentUserId, onClose, onReply, onDeleteForEveryone, onDeleteForMe, onSelect, colors, insets }) {
  const visible = !!message;
  const isMine = message?.senderId === currentUserId;
  const optionCount = 2 + (isMine ? 1 : 0) + 1; // Reply, Select, [Delete for everyone], Delete for me
  const menuHeight = optionCount * ACTION_MENU_ROW_HEIGHT + 8;
  const { width: screenW, height: screenH } = Dimensions.get('window');

  let left = screenW / 2 - ACTION_MENU_WIDTH / 2;
  let top = screenH / 2 - menuHeight / 2;
  if (anchor) {
    left = Math.min(Math.max(anchor.x - ACTION_MENU_WIDTH / 2, 12), screenW - ACTION_MENU_WIDTH - 12);
    const spaceBelow = screenH - anchor.y - insets.bottom - 90; // keep clear of the composer
    top = spaceBelow > menuHeight + 20
      ? anchor.y + 16
      : Math.max(anchor.y - menuHeight - 16, insets.top + 50);
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <TouchableOpacity style={styles.actionSheetBackdrop} activeOpacity={1} onPress={onClose}>
        <View
          style={[
            styles.floatingMenu,
            { top, left, width: ACTION_MENU_WIDTH, backgroundColor: colors.surface, borderColor: colors.surface },
            shadow(colors, 'float'),
          ]}
        >
          <TouchableOpacity style={styles.menuItem} onPress={() => onReply(message)}>
            <Reply size={18} color={colors.primary} />
            <Text style={[styles.menuItemText, { color: colors.text }]}>Reply</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.menuItem} onPress={() => onSelect(message)}>
            <CheckCircle2 size={18} color={colors.primary} />
            <Text style={[styles.menuItemText, { color: colors.text }]}>Select</Text>
          </TouchableOpacity>
          {isMine && (
            <TouchableOpacity style={styles.menuItem} onPress={() => onDeleteForEveryone(message)}>
              <Trash2 size={17} color={colors.lost} />
              <Text style={[styles.menuItemTextDestructive, { color: colors.lost }]}>Delete for everyone</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.menuItem} onPress={() => onDeleteForMe(message)}>
            <Trash2 size={17} color={colors.lost} />
            <Text style={[styles.menuItemTextDestructive, { color: colors.lost }]}>Delete for me</Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    </Modal>
  );
}

// How many lines a bubble shows before offering "Read more", and how many
// more it reveals per tap. Segmented on purpose, the whole point of the
// fix this replaces is that a long review/message no longer dumps its
// entire remaining length on screen the instant you tap once; each tap
// only grows the bubble by one more chunk, same as the source review's
// own home-screen card would let you do.
const COLLAPSED_LINES = 6;
const EXPAND_STEP_LINES = 6;

// Two-pass measurement: a message's real wrapped line count can't be read
// off the visually-clamped <Text numberOfLines={n}> itself (RN only
// reports back up to the lines it actually rendered), so a second,
// invisible copy of the same text, same style, same width, no line
// limit, is laid out once purely to learn the true total via
// onTextLayout. It's positioned absolutely inside this same wrapper so it
// inherits the exact width the bubble gives the visible text, which is
// what makes its line-wrapping match. Once totalLines is known this
// measurer un-mounts; it only exists for that one layout pass.
function ExpandableMessageText({ text, textStyle, linkColor }) {
  const [totalLines, setTotalLines] = useState(null);
  const [visibleLines, setVisibleLines] = useState(COLLAPSED_LINES);

  useEffect(() => {
    // A different message reusing this same list row (FlatList recycling)
    // needs its own fresh measurement, not the previous message's.
    setTotalLines(null);
    setVisibleLines(COLLAPSED_LINES);
  }, [text]);

  const needsClamp = totalLines !== null && totalLines > COLLAPSED_LINES;
  const isFullyExpanded = totalLines !== null && visibleLines >= totalLines;

  return (
    <View>
      {totalLines === null && (
        <Text
          style={[textStyle, { position: 'absolute', left: 0, right: 0, opacity: 0 }]}
          onTextLayout={(e) => setTotalLines(e.nativeEvent.lines.length)}
        >
          {text}
        </Text>
      )}
      <Text style={textStyle} numberOfLines={needsClamp ? visibleLines : undefined}>
        {text}
      </Text>
      {needsClamp && !isFullyExpanded && (
        <TouchableOpacity
          onPress={() => setVisibleLines((n) => Math.min(n + EXPAND_STEP_LINES, totalLines))}
          hitSlop={{ top: 4, bottom: 6, left: 4, right: 4 }}
          style={{ marginTop: 2 }}
        >
          <Text style={{ ...TYPOGRAPHY.captionBold, color: linkColor }}>Read more</Text>
        </TouchableOpacity>
      )}
      {needsClamp && isFullyExpanded && visibleLines > COLLAPSED_LINES && (
        <TouchableOpacity
          onPress={() => setVisibleLines(COLLAPSED_LINES)}
          hitSlop={{ top: 4, bottom: 6, left: 4, right: 4 }}
          style={{ marginTop: 2 }}
        >
          <Text style={{ ...TYPOGRAPHY.captionBold, color: linkColor }}>Show less</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

// The "+" button's menu, attach a title, start a poll, or (1:1 chats only)
// open the Minigames wheel. Built the same way as ChatMenu above.
function ComposerMenu({ visible, onClose, onAttach, onPoll, onMinigames, colors }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <TouchableOpacity style={styles.sheetBackdrop} activeOpacity={1} onPress={onClose}>
        <View style={[styles.composerSheet, { backgroundColor: colors.surface, borderColor: colors.surface }, shadow(colors, 'float')]}>
          <TouchableOpacity style={styles.menuItem} onPress={onAttach}>
            <Film size={18} color={colors.primary} />
            <Text style={[styles.menuItemText, { color: colors.text }]}>Attach a title</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.menuItem} onPress={onPoll}>
            <BarChart3 size={18} color={colors.primary} />
            <Text style={[styles.menuItemText, { color: colors.text }]}>Poll</Text>
          </TouchableOpacity>
          {onMinigames && (
            <TouchableOpacity style={styles.menuItem} onPress={onMinigames}>
              <Gamepad2 size={18} color={colors.primary} />
              <Text style={[styles.menuItemText, { color: colors.text }]}>Minigames</Text>
            </TouchableOpacity>
          )}
        </View>
      </TouchableOpacity>
    </Modal>
  );
}

// Header "⋮" menu, Clear chat + the disappearing-messages toggle.
function ChatMenu({ visible, onClose, onClearChat, disappearingOn, onToggleDisappearing, colors }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <TouchableOpacity style={styles.menuBackdrop} activeOpacity={1} onPress={onClose}>
        <View style={[styles.menuBox, { backgroundColor: colors.surface, borderColor: colors.surface }, shadow(colors, 'float')]}>
          <TouchableOpacity style={styles.menuItem} onPress={onToggleDisappearing}>
            <Timer size={17} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.menuItemText, { color: colors.text }]}>Disappearing messages</Text>
              <Text style={{ ...TYPOGRAPHY.micro, color: colors.textSecondary, marginTop: 1 }}>
                {disappearingOn ? 'On · 7 days' : 'Off'}
              </Text>
            </View>
            <View style={[styles.toggleTrack, { backgroundColor: disappearingOn ? colors.primary : colors.border }]}>
              <View style={[styles.toggleThumb, disappearingOn && styles.toggleThumbOn]} />
            </View>
          </TouchableOpacity>
          <TouchableOpacity style={styles.menuItem} onPress={onClearChat}>
            <Trash2 size={17} color={colors.lost} />
            <Text style={[styles.menuItemTextDestructive, { color: colors.lost }]}>Clear chat</Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  menuBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.3)' },
  menuBox: {
    position: 'absolute', top: Platform.OS === 'ios' ? 96 : 64, right: 16,
    borderRadius: RADIUS.md, borderWidth: 1,
    paddingVertical: SPACING.xs, minWidth: 220,
  },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingHorizontal: SPACING.base, paddingVertical: 10 },
  menuItemTextDestructive: { ...TYPOGRAPHY.bodySmallBold },
  menuItemText: { ...TYPOGRAPHY.bodySmallBold },
  toggleTrack: { width: 36, height: 20, borderRadius: RADIUS.sm, padding: 2, justifyContent: 'center' },
  toggleThumb: { width: 16, height: 16, borderRadius: 8, backgroundColor: '#fff' },
  toggleThumbOn: { alignSelf: 'flex-end' },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.3)', justifyContent: 'flex-end' },
  actionSheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  floatingMenu: {
    position: 'absolute', borderRadius: RADIUS.md, borderWidth: 1, paddingVertical: SPACING.xs,
  },
  composerSheet: {
    borderTopLeftRadius: RADIUS.lg, borderTopRightRadius: RADIUS.lg, borderWidth: 1,
    paddingVertical: SPACING.md, paddingBottom: 28,
  },
  headerAvatar: { width: 30, height: 30, borderRadius: 15 },
  headerAvatarFallback: { alignItems: 'center', justifyContent: 'center' },
  headerOnlineDot: {
    position: 'absolute', bottom: -1, right: -1,
    width: 10, height: 10, borderRadius: 5, borderWidth: 2,
  },
  systemRow: { alignItems: 'center', marginVertical: SPACING.sm },
  systemText: {
    ...TYPOGRAPHY.caption,
    paddingHorizontal: SPACING.sm, paddingVertical: SPACING.xs, borderRadius: RADIUS.pill,
  },
  selectableRow: { flexDirection: 'row', alignItems: 'center' },
  selectCircle: { paddingRight: SPACING.sm, paddingLeft: 2 },
  messageRow: { marginVertical: 3, flexDirection: 'row' },
  typingRow: { paddingHorizontal: SPACING.base, paddingBottom: 2 },
  typingText: { ...TYPOGRAPHY.caption, fontStyle: 'italic' },
  messageRowCard: { marginVertical: SPACING.sm, alignItems: 'center' },
  messageRowMine: { justifyContent: 'flex-end' },
  messageRowTheirs: { justifyContent: 'flex-start' },
  bubble: { maxWidth: '78%', paddingHorizontal: SPACING.md, paddingVertical: 10, borderRadius: 20 },
  senderName: { ...TYPOGRAPHY.overline, marginBottom: 2 },
  senderNameAboveCard: { ...TYPOGRAPHY.overline, marginBottom: 2, marginLeft: 2 },
  bubbleTextMine: { color: '#fff', ...TYPOGRAPHY.body },
  bubbleTextTheirs: { ...TYPOGRAPHY.body },
  timestamp: { ...TYPOGRAPHY.micro, fontSize: 10, marginTop: SPACING.xs, alignSelf: 'flex-end' },
});
