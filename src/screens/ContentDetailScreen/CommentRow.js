import React, { useMemo } from 'react';
import { View, Text } from 'react-native';
import { ThumbsUp, ThumbsDown } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../../theme/palette';
import { auth } from '../../services/firebase';
import { toggleCommentReaction } from '../../services/db';
import { playLikeSound } from '../../services/sounds';
import ReactionPill from '../../components/ReactionPill';
import { getTypography } from './constants';
import styles from './styles';

// ─── Comment row ─────────────────────────────────────────────────────────────
// Memoized — a comment's own like-toggle re-render no longer cascades into
// re-rendering every other comment/review on the screen too.
const CommentRow = React.memo(function CommentRow({ comment, contentId, ratingId, onReactionToggled }) {
  const colors = useThemeColors();
  const typography = useMemo(() => getTypography(colors), [colors]);
  const user = auth.currentUser;
  const likedBy = comment.likedBy || [];
  const dislikedBy = comment.dislikedBy || [];
  const iLiked = likedBy.includes(user?.uid);
  const iDisliked = dislikedBy.includes(user?.uid);

  const handleLike = () => {
    playLikeSound();
    Haptics.selectionAsync();
    // Reflect the toggle locally right away — the write still happens,
    // just not on the critical path for what's visible on screen. This
    // used to await the write and then re-fetch the whole comment list
    // before the like count changed, which is what made it feel slow.
    onReactionToggled(comment.id, 'like', iLiked);
    toggleCommentReaction(contentId, ratingId, comment.id, user?.uid, 'like', iLiked).catch(() => {
      onReactionToggled(comment.id, 'like', !iLiked); // roll back on failure
    });
  };

  const handleDislike = () => {
    Haptics.selectionAsync();
    onReactionToggled(comment.id, 'dislike', iDisliked);
    toggleCommentReaction(contentId, ratingId, comment.id, user?.uid, 'dislike', iDisliked).catch(() => {
      onReactionToggled(comment.id, 'dislike', !iDisliked);
    });
  };

  return (
    <View style={styles.commentRow}>
      <View style={{ flex: 1 }}>
        <Text style={typography.caption}>
          <Text style={{ fontFamily: 'Nunito-Bold', color: colors.text }}>{comment.userName}: </Text>
          {comment.text}
        </Text>
      </View>
      <View style={styles.reactionRow}>
        <ReactionPill
          icon={ThumbsUp} active={iLiked}
          count={likedBy.length} color={colors.primary} onPress={handleLike} size={12}
        />
        <ReactionPill
          icon={ThumbsDown} active={iDisliked}
          count={dislikedBy.length} color={colors.lost} onPress={handleDislike} size={12}
        />
      </View>
    </View>
  );
});

export default CommentRow;
