import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, Animated, StyleSheet } from 'react-native';
import { Swipeable } from 'react-native-gesture-handler';
import {
  ThumbsUp, ThumbsDown, MessageCircle, EyeOff, Pencil, CheckSquare, Square, ArrowUp,
} from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../../theme/palette';
import { DURATION, EASE, TYPOGRAPHY } from '../../theme/tokens';
import { auth } from '../../services/firebase';
import {
  getComments, addComment, editRating, toggleReviewReaction,
} from '../../services/db';
import { recordReviewToggled, evaluateBadgeProgress } from '../../services/badges';
import { playLikeSound } from '../../services/sounds';
import RatingBadge from '../../components/RatingBadge';
import { isPartialRating, seasonProgress } from '../../services/seasonRatings';
import ReactionPill from '../../components/ReactionPill';
import IconButton from '../../components/IconButton';
import CommentRow from './CommentRow';
import { getTypography, spacing, formatRatingTimeAgo } from './constants';
import styles from './styles';

// ─── Review card ──────────────────────────────────────────────────────────────
// Memoized for the same reason as CommentRow, and also gets a one-time
// mount fade+slide-in (see enterOpacity/enterSlide below), which now
// actually reads as intended for cards revealed via the "Load more" button,
// since a memoized card mounts exactly once instead of re-rendering (and
// thus re-running its mount effect logic) on unrelated parent state
// changes.
const ReviewCard = React.memo(function ReviewCard({ rating, contentId, isMine, onEdited, navigation }) {
  const colors = useThemeColors();
  const typography = useMemo(() => getTypography(colors), [colors]);
  const [commentText, setCommentText] = useState('');
  const [comments, setComments] = useState([]);
  const [showComments, setShowComments] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(rating.reviewTitle || '');
  const [editText, setEditText] = useState(rating.review || '');
  const [editSpoiler, setEditSpoiler] = useState(!!rating.spoiler);
  const [spoilerRevealed, setSpoilerRevealed] = useState(false);

  // Mount-in fade/slide, mainly noticeable for cards revealed via the
  // "Load more" button, which used to pop in abruptly. Runs once (this
  // component now only ever mounts once thanks to React.memo above,
  // rather than potentially re-mounting on unrelated re-renders).
  const enterOpacity = useRef(new Animated.Value(0)).current;
  const enterSlide = useRef(new Animated.Value(12)).current;
  useEffect(() => {
    Animated.parallel([
      Animated.timing(enterOpacity, { toValue: 1, duration: DURATION.modal, easing: EASE.standard, useNativeDriver: true }),
      Animated.timing(enterSlide, { toValue: 0, duration: DURATION.modal, easing: EASE.standard, useNativeDriver: true }),
    ]).start();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const user = auth.currentUser;
  // Local optimistic override for this review's own like/dislike, starts
  // from the rating prop but updates instantly on tap instead of waiting
  // on a full onEdited() (parent reload) round trip. Resyncs if the
  // underlying rating actually changes identity (a real reload landed).
  const [localReaction, setLocalReaction] = useState({ likedBy: rating.likedBy || [], dislikedBy: rating.dislikedBy || [] });
  useEffect(() => {
    setLocalReaction({ likedBy: rating.likedBy || [], dislikedBy: rating.dislikedBy || [] });
  }, [rating.id, rating.likedBy, rating.dislikedBy]);
  const likedBy = localReaction.likedBy;
  const dislikedBy = localReaction.dislikedBy;
  const iLiked = likedBy.includes(user?.uid);
  const iDisliked = dislikedBy.includes(user?.uid);

  // Local optimistic update for a single comment's reaction, mirrors the
  // review-level applyLocalReaction above, avoiding a full loadComments()
  // re-fetch just to reflect one like/dislike tap.
  const applyLocalCommentReaction = (commentId, type, wasAlready) => {
    setComments((prev) => prev.map((c) => {
      if (c.id !== commentId) return c;
      const uid = user?.uid;
      const nextLiked = new Set(c.likedBy || []);
      const nextDisliked = new Set(c.dislikedBy || []);
      if (type === 'like') {
        wasAlready ? nextLiked.delete(uid) : nextLiked.add(uid);
        nextDisliked.delete(uid);
      } else {
        wasAlready ? nextDisliked.delete(uid) : nextDisliked.add(uid);
        nextLiked.delete(uid);
      }
      return { ...c, likedBy: [...nextLiked], dislikedBy: [...nextDisliked] };
    }));
  };

  const loadComments = async () => {
    const c = await getComments(contentId, rating.id);
    setComments(c);
  };

  const toggleComments = async () => {
    Haptics.selectionAsync();
    if (!showComments) await loadComments();
    setShowComments(!showComments);
  };

  const submitComment = async () => {
    if (!commentText.trim()) return;
    await addComment(contentId, rating.id, {
      userId: user?.uid,
      userName: user?.displayName || 'Someone',
      text: commentText.trim(),
    });
    setCommentText('');
    await loadComments();
  };

  const saveEdit = async () => {
    const hadReviewBefore = !!(rating.review && rating.review.trim().length > 0);
    const hasReviewNow = !!editText.trim();
    await editRating(contentId, rating.id, {
      review: editText.trim() || null,
      reviewTitle: hasReviewNow ? (editTitle.trim() || null) : null,
      spoiler: editSpoiler,
    });
    if (user?.uid && hadReviewBefore !== hasReviewNow) {
      recordReviewToggled(user.uid, hasReviewNow)
        .then((stats) => stats && evaluateBadgeProgress(user.uid, stats))
        .catch(() => {});
    }
    setEditing(false);
    onEdited();
  };

  // Same reasoning as CommentRow's handlers below, flip the local count
  // immediately, pass the already-known state through to skip the
  // server-side read, and only touch the parent's full reload if the
  // write actually fails.
  const applyLocalReaction = (type, wasAlready) => {
    setLocalReaction((prev) => {
      const uid = user?.uid;
      const nextLiked = new Set(prev.likedBy);
      const nextDisliked = new Set(prev.dislikedBy);
      if (type === 'like') {
        wasAlready ? nextLiked.delete(uid) : nextLiked.add(uid);
        nextDisliked.delete(uid);
      } else {
        wasAlready ? nextDisliked.delete(uid) : nextDisliked.add(uid);
        nextLiked.delete(uid);
      }
      return { likedBy: [...nextLiked], dislikedBy: [...nextDisliked] };
    });
  };

  const handleLikeReview = () => {
    playLikeSound();
    Haptics.selectionAsync();
    applyLocalReaction('like', iLiked);
    toggleReviewReaction(contentId, rating.id, user?.uid, 'like', iLiked).catch(() => {
      applyLocalReaction('like', !iLiked); // roll back on failure
    });
  };

  const handleDislikeReview = () => {
    Haptics.selectionAsync();
    applyLocalReaction('dislike', iDisliked);
    toggleReviewReaction(contentId, rating.id, user?.uid, 'dislike', iDisliked).catch(() => {
      applyLocalReaction('dislike', !iDisliked);
    });
  };

  // Swipe-to-react, swipe right reveals a quick Like action, swipe left
  // reveals Dislike, both calling the same handlers as the tap-based
  // ReactionPills below so the two input methods never fall out of sync.
  // The Swipeable auto-closes right after firing so it doesn't sit open.
  const swipeRef = useRef(null);
  const renderLeftActions = (progress, dragX) => {
    const scale = dragX.interpolate({ inputRange: [0, 80], outputRange: [0.6, 1], extrapolate: 'clamp' });
    return (
      <TouchableOpacity
        style={[swipeStyles.action, { backgroundColor: `${colors.primary}22` }]}
        onPress={() => { handleLikeReview(); swipeRef.current?.close(); }}
      >
        <Animated.View style={{ transform: [{ scale }] }}>
          <ThumbsUp size={20} color={colors.primary} fill={iLiked ? colors.primary : 'transparent'} />
        </Animated.View>
      </TouchableOpacity>
    );
  };
  const renderRightActions = (progress, dragX) => {
    const scale = dragX.interpolate({ inputRange: [-80, 0], outputRange: [1, 0.6], extrapolate: 'clamp' });
    return (
      <TouchableOpacity
        style={[swipeStyles.action, { backgroundColor: `${colors.lost}22` }]}
        onPress={() => { handleDislikeReview(); swipeRef.current?.close(); }}
      >
        <Animated.View style={{ transform: [{ scale }] }}>
          <ThumbsDown size={20} color={colors.lost} fill={iDisliked ? colors.lost : 'transparent'} />
        </Animated.View>
      </TouchableOpacity>
    );
  };

  return (
    <Swipeable
      ref={swipeRef}
      renderLeftActions={renderLeftActions}
      renderRightActions={renderRightActions}
      leftThreshold={60}
      rightThreshold={60}
      overshootLeft={false}
      overshootRight={false}
    >
    <Animated.View
      style={[
        styles.reviewCard,
        { backgroundColor: colors.bg, borderColor: `${colors.primary}55` },
        { opacity: enterOpacity, transform: [{ translateY: enterSlide }] },
      ]}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <TouchableOpacity onPress={() => navigation.navigate('PublicProfile', { userId: rating.userId, userName: rating.userName })}>
          <Text style={[typography.body, { fontFamily: 'Nunito-Bold', color: colors.primary }]}>
            {rating.userName}
          </Text>
        </TouchableOpacity>
        <RatingBadge rating={rating.stars} size="sm" />
      </View>

      <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs, flexWrap: 'wrap', alignItems: 'center' }}>
        {rating.recommendPercent != null && (
          <View style={[styles.recommendPill, { backgroundColor: colors.bg, borderColor: colors.separator }]}>
            <ThumbsUp size={11} color={colors.tertiary} fill={colors.tertiary} />
            <Text style={[styles.recommendPillText, { color: colors.tertiary }]}>{rating.recommendPercent}% recommend</Text>
          </View>
        )}
        {isPartialRating(rating) && seasonProgress(rating) && (
          <Text style={[typography.caption, { color: '#F59E0B' }]}>
            Rated {seasonProgress(rating).rated} of {seasonProgress(rating).total} seasons
          </Text>
        )}
        {rating.edited && <Text style={typography.caption}>(edited)</Text>}
        {!!formatRatingTimeAgo(rating.createdAt) && (
          <Text style={typography.caption}>{formatRatingTimeAgo(rating.createdAt)}</Text>
        )}
      </View>

      {editing ? (
        <>
          <TextInput
            style={[styles.editInput, { backgroundColor: colors.surface, color: colors.text, fontFamily: 'Nunito-Bold', fontSize: 15, marginTop: spacing.sm }]}
            value={editTitle}
            onChangeText={setEditTitle}
            placeholder="Give your review a headline (optional)"
            placeholderTextColor={colors.textSecondary}
            maxLength={80}
          />
          <TextInput
            style={[styles.editInput, { backgroundColor: colors.surface, color: colors.text }]}
            multiline
            value={editText}
            onChangeText={setEditText}
            placeholder="What did you think?"
            placeholderTextColor={colors.textSecondary}
          />
          <TouchableOpacity
            style={styles.spoilerToggle}
            onPress={() => { Haptics.selectionAsync(); setEditSpoiler((s) => !s); }}
          >
            {editSpoiler ? (
              <CheckSquare size={18} color={colors.primary} />
            ) : (
              <Square size={18} color={colors.textSecondary} />
            )}
            <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, marginLeft: 6 }}>Contains spoilers</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={saveEdit}>
            <Text style={{ color: colors.primary, marginTop: spacing.xs, fontFamily: 'Nunito-Bold' }}>Save</Text>
          </TouchableOpacity>
        </>
      ) : rating.review ? (
        rating.spoiler && !spoilerRevealed ? (
          <TouchableOpacity
            style={[styles.spoilerBlock, { backgroundColor: colors.bg, borderColor: colors.separator }]}
            activeOpacity={0.8}
            onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); setSpoilerRevealed(true); }}
          >
            <EyeOff size={16} color={colors.textSecondary} />
            <Text style={[styles.spoilerBlockText, { color: colors.textSecondary }]}>Spoiler warning, tap to reveal</Text>
          </TouchableOpacity>
        ) : (
          <>
            {!!rating.reviewTitle && (
              <Text style={[styles.reviewHeadline, { color: colors.text }]}>{rating.reviewTitle}</Text>
            )}
            <Text style={[typography.body, { marginTop: rating.reviewTitle ? 4 : spacing.sm, lineHeight: 22 }]}>{rating.review}</Text>
          </>
        )
      ) : isMine ? (
        <TouchableOpacity onPress={() => { Haptics.selectionAsync(); setEditing(true); }} style={{ marginTop: spacing.sm }}>
          <Text style={{ color: colors.primary, ...TYPOGRAPHY.caption }}>+ Write a review</Text>
        </TouchableOpacity>
      ) : null}

      <View style={styles.reviewActionsRow}>
        <View style={styles.reviewReactions}>
          <ReactionPill
            icon={ThumbsUp} active={iLiked}
            count={likedBy.length} color={colors.primary} onPress={handleLikeReview}
          />
          <ReactionPill
            icon={ThumbsDown} active={iDisliked}
            count={dislikedBy.length} color={colors.lost} onPress={handleDislikeReview}
          />
          <ReactionPill
            icon={MessageCircle} active={showComments}
            count={comments.length} color={colors.tertiary} onPress={toggleComments}
          />
        </View>

        {isMine && !editing && (
          <TouchableOpacity
            onPress={() => { Haptics.selectionAsync(); setEditing(true); }}
            style={[styles.editPill, { backgroundColor: `${colors.primary}22` }]}
          >
            <Pencil size={13} color={colors.primary} />
            <Text style={{ color: colors.primary, ...TYPOGRAPHY.captionBold }}>Edit</Text>
          </TouchableOpacity>
        )}
      </View>

      {showComments && (
        <View style={[styles.commentsBox, { borderTopColor: colors.border }]}>
          {comments.map((c) => (
            <CommentRow key={c.id} comment={c} contentId={contentId} ratingId={rating.id} onReactionToggled={applyLocalCommentReaction} />
          ))}
          <View style={styles.commentComposer}>
            <TextInput
              style={[styles.commentInput, { backgroundColor: colors.bg, color: colors.text, borderColor: colors.border }]}
              placeholder="Add a comment…"
              placeholderTextColor={colors.textSecondary}
              value={commentText}
              onChangeText={setCommentText}
              onSubmitEditing={submitComment}
              returnKeyType="send"
            />
            <IconButton
              icon={ArrowUp}
              variant="solid"
              buttonSize={34}
              size={17}
              haptic="light"
              onPress={submitComment}
            />
          </View>
        </View>
      )}
    </Animated.View>
    </Swipeable>
  );
});

const swipeStyles = StyleSheet.create({
  action: {
    width: 64, alignItems: 'center', justifyContent: 'center',
    borderRadius: 14, marginVertical: 2,
  },
});

export default ReviewCard;
