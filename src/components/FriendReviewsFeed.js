import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, TouchableOpacity, TextInput, Modal, ScrollView,
  ActivityIndicator, TouchableWithoutFeedback, StyleSheet,
} from 'react-native';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { MotiView, AnimatePresence } from 'moti';
import {
  X, ThumbsUp, ThumbsDown, MessageCircle, Send, Star, User,
} from 'lucide-react-native';
import { useThemeColors } from '../theme/palette';
import { SPACING, RADIUS, TYPOGRAPHY, shadow } from '../theme/tokens';
import {
  clearReviewFromFeed, toggleReviewReaction, getComments, addComment,
  toggleCommentReaction, createOrGetDirectChat, sendMessage,
} from '../services/db';
import { auth } from '../services/firebase';
import SwipeableReviewStack from './SwipeableReviewStack';

// Home screen's "friends' reviews" feed — sits above the level-progress
// card. Renders nothing (not even a header) when there's nothing to show,
// so an inactive friend group never leaves a permanent empty section here.
//
// Controlled by the parent (HomeScreen): `reviews`/`loading` come in as
// props and `onReviewsChange` pushes optimistic updates back up, rather
// than this component fetching on its own mount. HomeScreen decides WHEN
// the underlying database call happens (cold app open + pull-to-refresh
// only) — this component only ever renders what it's handed.
export default function FriendReviewsFeed({ reviews, loading, error, onRetry, onReviewsChange, friends, navigation }) {
  const colors = useThemeColors();
  const user = auth.currentUser;
  const [commentsFor, setCommentsFor] = useState(null); // { rating, content } | null
  const [shareFor, setShareFor] = useState(null);

  const friendsById = useMemo(() => new Map((friends || []).map((f) => [f.id, f])), [friends]);

  // FIXED: a plain swipe used to only advance the local stack and never
  // call clearReviewFromFeed — only the X button persisted a dismissal.
  // That meant swiped-away reviews came back on the next refresh/app open,
  // which read as "clearing" doing nothing. Both paths now persist
  // identically: onAdvance fires once a card has fully left the stack
  // either way (see SwipeableReviewStack's onSwipedAway), and that's the
  // single place this calls clearReviewFromFeed. dismissSignals still only
  // exists to let the X button trigger the same fling-away animation a
  // drag-swipe produces — it's purely visual now, not a persistence gate.
  const [dismissSignals, setDismissSignals] = useState({});

  const handleDismiss = (ratingId) => {
    Haptics.selectionAsync();
    setDismissSignals((prev) => ({ ...prev, [ratingId]: (prev[ratingId] || 0) + 1 }));
  };

  const handleAdvance = () => {
    const row = reviews[0];
    if (!row) return;
    const id = row.rating.id;
    onReviewsChange(reviews.filter((r) => r.rating.id !== id));
    clearReviewFromFeed(user.uid, id).catch(() => {});
  };

  const handleReaction = (row, type) => {
    const { rating, content } = row;
    const already = type === 'like' ? (rating.likedBy || []).includes(user.uid) : (rating.dislikedBy || []).includes(user.uid);
    Haptics.selectionAsync();
    // Optimistic — flip locally, roll back this one row if the write fails.
    onReviewsChange(reviews.map((r) => {
      if (r.rating.id !== rating.id) return r;
      const likedBy = new Set(r.rating.likedBy || []);
      const dislikedBy = new Set(r.rating.dislikedBy || []);
      if (type === 'like') { already ? likedBy.delete(user.uid) : likedBy.add(user.uid); dislikedBy.delete(user.uid); }
      else { already ? dislikedBy.delete(user.uid) : dislikedBy.add(user.uid); likedBy.delete(user.uid); }
      return { ...r, rating: { ...r.rating, likedBy: [...likedBy], dislikedBy: [...dislikedBy] } };
    }));
    toggleReviewReaction(content.id, rating.id, user.uid, type, already).catch(() => {
      onReviewsChange(reviews.map((r) => (r.rating.id === rating.id ? row : r)));
    });
  };

  // A load failure still needs to render SOMETHING — this used to be
  // invisible (silent catch, section just never appeared), which is
  // exactly what made "the review doesn't come on home" impossible to
  // diagnose from outside. Now the real error shows here, with a retry.
  if (loading) return null;
  if (!error && (!reviews || reviews.length === 0)) return null;

  return (
    <View style={{ marginTop: SPACING.base }}>
      <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.textSecondary, marginBottom: SPACING.sm, marginLeft: 2 }}>
        FRIENDS' REVIEWS
      </Text>

      {!!error && (
        <View style={[{ backgroundColor: colors.surface, borderRadius: RADIUS.md, padding: SPACING.md, marginBottom: SPACING.sm, borderLeftWidth: 3, borderColor: colors.lost }]}>
          <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.text }}>Couldn't refresh friends' reviews</Text>
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 4 }}>{error}</Text>
          {!!onRetry && (
            <TouchableOpacity onPress={onRetry} style={{ marginTop: SPACING.sm, alignSelf: 'flex-start' }}>
              <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.primary }}>Try again</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      <SwipeableReviewStack
        reviews={reviews}
        onAdvance={handleAdvance}
        dismissSignals={dismissSignals}
        renderCard={(row) => (
          <FeedCard
            row={row}
            friend={friendsById.get(row.rating.userId)}
            colors={colors}
            onPress={() => navigation.navigate('ContentDetail', { contentId: row.content.id })}
            onDismiss={() => handleDismiss(row.rating.id)}
            onLike={() => handleReaction(row, 'like')}
            onDislike={() => handleReaction(row, 'dislike')}
            onComment={() => setCommentsFor(row)}
            onShare={() => setShareFor(row)}
            myUid={user.uid}
          />
        )}
      />

      <CommentsModal
        row={commentsFor}
        visible={!!commentsFor}
        onClose={() => setCommentsFor(null)}
        colors={colors}
        myUid={user?.uid}
        myName={user?.displayName}
      />
      <ShareToChatSheet
        row={shareFor}
        visible={!!shareFor}
        onClose={() => setShareFor(null)}
        friends={friends}
        colors={colors}
        me={user}
      />
    </View>
  );
}

function FeedCard({ row, friend, colors, onPress, onDismiss, onLike, onDislike, onComment, onShare, myUid }) {
  const { rating, content } = row;
  const liked = (rating.likedBy || []).includes(myUid);
  const disliked = (rating.dislikedBy || []).includes(myUid);
  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={onPress}
      style={[{ backgroundColor: colors.surface, borderRadius: RADIUS.md, padding: SPACING.md, marginBottom: SPACING.sm }, shadow(colors, 'card')]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {friend?.photoURL ? (
          <Image source={{ uri: friend.photoURL }} style={styles.avatar} contentFit="cover" cachePolicy="memory-disk" />
        ) : (
          <View style={[styles.avatar, styles.avatarFallback, { backgroundColor: colors.bg }]}>
            <User size={14} color={colors.textSecondary} />
          </View>
        )}
        <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.text, marginLeft: SPACING.sm, flex: 1 }} numberOfLines={1}>
          {friend?.name || rating.userName} reviewed {content?.name}
        </Text>
        <TouchableOpacity onPress={onDismiss} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} style={{ padding: 2 }}>
          <X size={16} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: SPACING.sm, gap: 6 }}>
        <Star size={13} color={colors.secondary} fill={colors.secondary} />
        <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.secondary }}>{rating.stars}/10</Text>
      </View>

      {!!rating.reviewTitle && (
        <Text style={{ fontFamily: 'Nunito-Bold', fontSize: 15, color: colors.text, marginTop: SPACING.xs }} numberOfLines={1}>
          {rating.reviewTitle}
        </Text>
      )}
      <Text style={{ ...TYPOGRAPHY.body, color: colors.textSecondary, marginTop: 4 }} numberOfLines={2}>
        {rating.review}
      </Text>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.lg, marginTop: SPACING.sm }}>
        <TouchableOpacity onPress={onLike} style={styles.actionBtn} hitSlop={{ top: 8, bottom: 8 }}>
          <ThumbsUp size={15} color={liked ? colors.primary : colors.textSecondary} fill={liked ? colors.primary : 'transparent'} />
          {!!(rating.likedBy || []).length && (
            <Text style={{ ...TYPOGRAPHY.caption, color: liked ? colors.primary : colors.textSecondary, marginLeft: 4 }}>
              {rating.likedBy.length}
            </Text>
          )}
        </TouchableOpacity>
        <TouchableOpacity onPress={onDislike} style={styles.actionBtn} hitSlop={{ top: 8, bottom: 8 }}>
          <ThumbsDown size={15} color={disliked ? colors.lost : colors.textSecondary} fill={disliked ? colors.lost : 'transparent'} />
        </TouchableOpacity>
        <TouchableOpacity onPress={onComment} style={styles.actionBtn} hitSlop={{ top: 8, bottom: 8 }}>
          <MessageCircle size={15} color={colors.textSecondary} />
        </TouchableOpacity>
        <TouchableOpacity onPress={onShare} style={styles.actionBtn} hitSlop={{ top: 8, bottom: 8 }}>
          <Send size={15} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>
    </TouchableOpacity>
  );
}

// Lightweight comments modal — same underlying comment functions ReviewCard
// uses on the content detail screen (addComment/getComments/
// toggleCommentReaction), just a simpler standalone list here since this
// needs to work from the Home screen, not just from inside a title's page.
function CommentsModal({ row, visible, onClose, colors, myUid, myName }) {
  const [comments, setComments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!visible || !row) return;
    setLoading(true);
    getComments(row.content.id, row.rating.id).then(setComments).catch(() => setComments([])).finally(() => setLoading(false));
  }, [visible, row]);

  const handleSend = async () => {
    if (!text.trim() || sending || !row) return;
    setSending(true);
    const body = text.trim();
    setText('');
    try {
      const ref = await addComment(row.content.id, row.rating.id, { userId: myUid, userName: myName || 'Someone', text: body });
      setComments((prev) => [...prev, { id: ref.id, userId: myUid, userName: myName || 'Someone', text: body, likedBy: [], dislikedBy: [] }]);
    } finally {
      setSending(false);
    }
  };

  const toggleLike = (comment) => {
    if (!row) return;
    const already = (comment.likedBy || []).includes(myUid);
    setComments((prev) => prev.map((c) => (c.id === comment.id
      ? { ...c, likedBy: already ? c.likedBy.filter((id) => id !== myUid) : [...(c.likedBy || []), myUid] }
      : c)));
    toggleCommentReaction(row.content.id, row.rating.id, comment.id, myUid, 'like', already).catch(() => {});
  };

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <AnimatePresence>
        {visible && (
          <View style={StyleSheet.absoluteFill}>
            <TouchableWithoutFeedback onPress={onClose}>
              <MotiView from={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ type: 'timing', duration: 160 }} style={styles.backdrop} />
            </TouchableWithoutFeedback>
            <MotiView
              from={{ translateY: 400 }} animate={{ translateY: 0 }} exit={{ translateY: 400 }}
              transition={{ type: 'spring', damping: 20, mass: 0.8 }}
              style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.border }]}
            >
              <View style={styles.grabber} />
              <Text style={{ fontFamily: 'Nunito-Bold', fontSize: 16, color: colors.text, marginBottom: SPACING.md }}>Comments</Text>
              {loading ? (
                <ActivityIndicator color={colors.primary} style={{ marginVertical: SPACING.xl }} />
              ) : (
                <ScrollView style={{ maxHeight: 280 }} showsVerticalScrollIndicator={false}>
                  {comments.length === 0 ? (
                    <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, textAlign: 'center', marginVertical: SPACING.lg }}>
                      No comments yet — be the first.
                    </Text>
                  ) : comments.map((c) => (
                    <View key={c.id} style={{ marginBottom: SPACING.md }}>
                      <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.text }}>{c.userName}</Text>
                      <Text style={{ ...TYPOGRAPHY.body, color: colors.textSecondary, marginTop: 2 }}>{c.text}</Text>
                      <TouchableOpacity onPress={() => toggleLike(c)} style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4 }}>
                        <ThumbsUp size={12} color={(c.likedBy || []).includes(myUid) ? colors.primary : colors.textSecondary} fill={(c.likedBy || []).includes(myUid) ? colors.primary : 'transparent'} />
                        {!!(c.likedBy || []).length && <Text style={{ ...TYPOGRAPHY.overline, color: colors.textSecondary, marginLeft: 4 }}>{c.likedBy.length}</Text>}
                      </TouchableOpacity>
                    </View>
                  ))}
                </ScrollView>
              )}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginTop: SPACING.sm }}>
                <TextInput
                  value={text}
                  onChangeText={setText}
                  placeholder="Add a comment…"
                  placeholderTextColor={colors.textSecondary}
                  style={{ flex: 1, backgroundColor: colors.bg, borderRadius: RADIUS.pill, paddingHorizontal: SPACING.md, paddingVertical: 10, color: colors.text }}
                />
                <TouchableOpacity onPress={handleSend} disabled={sending || !text.trim()} style={{ padding: 8 }}>
                  <Send size={20} color={text.trim() ? colors.primary : colors.textSecondary} />
                </TouchableOpacity>
              </View>
            </MotiView>
          </View>
        )}
      </AnimatePresence>
    </Modal>
  );
}

// Share-to-chat — picks a friend, opens/creates the DM, drops in a plain
// text summary of the review. Deliberately plain text rather than the
// content_card message type: that renderer's exact expected shape wasn't
// available to confirm review-specific fields would display correctly, and
// a guaranteed-to-render text message beats a maybe-broken rich card.
function ShareToChatSheet({ row, visible, onClose, friends, colors, me }) {
  const [sendingTo, setSendingTo] = useState(null);
  const [sentTo, setSentTo] = useState(new Set());

  const handleShare = async (friend) => {
    if (!row || sendingTo) return;
    setSendingTo(friend.id);
    try {
      const chat = await createOrGetDirectChat(
        { uid: me.uid, name: me.displayName, photoURL: me.photoURL },
        { uid: friend.id, name: friend.name, photoURL: friend.photoURL }
      );
      // Full review text, no manual truncation — a hard-cut "…" with no
      // way to expand was exactly the complaint. Whatever "show more" the
      // chat message bubble itself offers for long text (if it has one)
      // takes over from here; this just stops cutting the content short
      // before it even gets there.
      const text = `⭐ ${row.rating.userName} rated "${row.content.name}" ${row.rating.stars}/10${row.rating.review ? `\n"${row.rating.review}"` : ''}`;
      await sendMessage(chat.id, { senderId: me.uid, senderName: me.displayName || 'Someone', senderPhotoURL: me.photoURL || null, text });
      setSentTo((prev) => new Set(prev).add(friend.id));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setSendingTo(null);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <AnimatePresence>
        {visible && (
          <View style={StyleSheet.absoluteFill}>
            <TouchableWithoutFeedback onPress={onClose}>
              <MotiView from={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ type: 'timing', duration: 160 }} style={styles.backdrop} />
            </TouchableWithoutFeedback>
            <MotiView
              from={{ translateY: 340 }} animate={{ translateY: 0 }} exit={{ translateY: 340 }}
              transition={{ type: 'spring', damping: 20, mass: 0.8 }}
              style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.border }]}
            >
              <View style={styles.grabber} />
              <Text style={{ fontFamily: 'Nunito-Bold', fontSize: 16, color: colors.text, marginBottom: SPACING.md }}>Share with</Text>
              <ScrollView style={{ maxHeight: 320 }} showsVerticalScrollIndicator={false}>
                {(friends || []).map((f) => (
                  <TouchableOpacity
                    key={f.id}
                    onPress={() => handleShare(f)}
                    disabled={sendingTo === f.id}
                    style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10 }}
                  >
                    {f.photoURL ? (
                      <Image source={{ uri: f.photoURL }} style={styles.avatar} contentFit="cover" cachePolicy="memory-disk" />
                    ) : (
                      <View style={[styles.avatar, styles.avatarFallback, { backgroundColor: colors.bg }]}>
                        <User size={14} color={colors.textSecondary} />
                      </View>
                    )}
                    <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.text, marginLeft: SPACING.sm, flex: 1 }}>{f.name}</Text>
                    {sendingTo === f.id ? (
                      <ActivityIndicator size="small" color={colors.primary} />
                    ) : sentTo.has(f.id) ? (
                      <Text style={{ ...TYPOGRAPHY.caption, color: colors.primary }}>Sent</Text>
                    ) : null}
                  </TouchableOpacity>
                ))}
              </ScrollView>
              <TouchableOpacity onPress={onClose} style={{ marginTop: SPACING.md, borderRadius: RADIUS.pill, paddingVertical: 12, alignItems: 'center', backgroundColor: colors.primary }}>
                <Text style={{ color: '#fff', fontFamily: 'Nunito-Bold', fontSize: 15 }}>Done</Text>
              </TouchableOpacity>
            </MotiView>
          </View>
        )}
      </AnimatePresence>
    </Modal>
  );
}

const styles = StyleSheet.create({
  avatar: { width: 26, height: 26, borderRadius: 13 },
  avatarFallback: { alignItems: 'center', justifyContent: 'center' },
  actionBtn: { flexDirection: 'row', alignItems: 'center' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(6,10,16,0.6)' },
  sheet: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    borderTopLeftRadius: RADIUS.lg, borderTopRightRadius: RADIUS.lg,
    borderWidth: 1, borderBottomWidth: 0, padding: SPACING.lg, paddingBottom: SPACING.xl,
  },
  grabber: { width: 36, height: 4, borderRadius: 2, backgroundColor: 'rgba(150,150,150,0.4)', alignSelf: 'center', marginBottom: SPACING.md },
});
