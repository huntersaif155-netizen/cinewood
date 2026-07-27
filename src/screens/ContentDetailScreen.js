import React, { useEffect, useState, useCallback, useRef } from 'react';
import { auth } from '../services/firebase';
import {
  View, Text, Image, ScrollView, TouchableOpacity, TextInput,
  StyleSheet, Alert, Animated, Linking, Platform,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, gradients, spacing, radius, typography } from '../theme/theme';
import RatingBadge from '../components/RatingBadge';
import RatingHistogram from '../components/RatingHistogram';
import RateModal from '../components/RateModal';
import {
  getContentById, getRatingsForContent, addRating, editRating,
  logActivity, addComment, getComments, toggleCommentReaction,
  addToWatchlist, removeFromWatchlist, isInWatchlist, deleteContent,
  getContentByTmdbId, addContent, toggleReviewReaction,
} from '../services/db';
import { getTMDbDetails } from '../services/tmdb';
import { playLikeSound } from '../services/sounds';

// ─── Reusable animated scale-press button ───────────────────────────────────
function PressableScale({ onPress, children, style, disabled }) {
  const scale = useRef(new Animated.Value(1)).current;
  const pressIn = () =>
    Animated.spring(scale, { toValue: 0.93, useNativeDriver: true, speed: 80, bounciness: 4 }).start();
  const pressOut = () =>
    Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 30, bounciness: 6 }).start();

  return (
    <TouchableOpacity
      onPress={onPress}
      onPressIn={pressIn}
      onPressOut={pressOut}
      activeOpacity={1}
      disabled={disabled}
    >
      <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>
    </TouchableOpacity>
  );
}

// ─── Info pill ───────────────────────────────────────────────────────────────
function InfoPill({ icon, label }) {
  if (!label) return null;
  return (
    <View style={styles.infoPill}>
      <Ionicons name={icon} size={12} color={colors.textSecondary} />
      <Text style={styles.infoPillText}>{label}</Text>
    </View>
  );
}

// ─── Cast member card ────────────────────────────────────────────────────────
function CastCard({ person }) {
  return (
    <View style={styles.castCard}>
      {person.profileUrl ? (
        <Image source={{ uri: person.profileUrl }} style={styles.castPhoto} />
      ) : (
        <View style={[styles.castPhoto, styles.castPhotoPlaceholder]}>
          <Ionicons name="person" size={20} color={colors.textSecondary} />
        </View>
      )}
      <Text style={styles.castName} numberOfLines={1}>{person.name}</Text>
      {!!person.character && (
        <Text style={styles.castChar} numberOfLines={1}>{person.character}</Text>
      )}
    </View>
  );
}

// ─── Friend rating pill (horizontal strip) ───────────────────────────────────
function FriendPill({ rating, isMine, navigation }) {
  return (
    <TouchableOpacity
      style={[styles.friendPill, isMine && styles.friendPillMine]}
      onPress={() => {
        Haptics.selectionAsync();
        navigation.navigate('PublicProfile', { userId: rating.userId, userName: rating.userName });
      }}
      activeOpacity={0.75}
    >
      <View style={[styles.friendAvatar, isMine && styles.friendAvatarMine]}>
        <Text style={styles.friendAvatarText}>{(rating.userName || '?')[0].toUpperCase()}</Text>
      </View>
      <Text style={styles.friendPillName} numberOfLines={1}>{isMine ? 'You' : rating.userName}</Text>
      <RatingBadge rating={rating.stars} size="sm" />
      {rating.recommend && (
        <Text style={styles.friendPillTag}>{rating.recommend}</Text>
      )}
    </TouchableOpacity>
  );
}

// ─── Recommended title card (horizontal strip) ───────────────────────────────
function RecommendationCard({ item, onPress, loading }) {
  return (
    <TouchableOpacity
      style={styles.recCard}
      onPress={() => { Haptics.selectionAsync(); onPress(); }}
      activeOpacity={0.8}
      disabled={loading}
    >
      {item.posterUrl ? (
        <Image source={{ uri: item.posterUrl }} style={styles.recPoster} />
      ) : (
        <View style={[styles.recPoster, styles.recPosterPlaceholder]}>
          <Ionicons name="film-outline" size={22} color={colors.textSecondary} />
        </View>
      )}
      {loading && (
        <View style={styles.recLoadingOverlay}>
          <Ionicons name="hourglass-outline" size={18} color="#fff" />
        </View>
      )}
      <Text style={styles.recName} numberOfLines={2}>{item.name}</Text>
      {item.tmdbRating != null && (
        <View style={styles.recRatingRow}>
          <Ionicons name="star" size={10} color="#01b4e4" />
          <Text style={styles.recRatingText}>{item.tmdbRating}</Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

// ─── Comment row ─────────────────────────────────────────────────────────────
function CommentRow({ comment, contentId, ratingId, onReactionToggled }) {
  const user = auth.currentUser;
  const likedBy = comment.likedBy || [];
  const dislikedBy = comment.dislikedBy || [];
  const iLiked = likedBy.includes(user?.uid);
  const iDisliked = dislikedBy.includes(user?.uid);

  const likeScale = useRef(new Animated.Value(1)).current;

  const handleLike = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    playLikeSound();
    Animated.sequence([
      Animated.spring(likeScale, { toValue: 1.4, useNativeDriver: true, speed: 80 }),
      Animated.spring(likeScale, { toValue: 1, useNativeDriver: true, speed: 30 }),
    ]).start();
    await toggleCommentReaction(contentId, ratingId, comment.id, user?.uid, 'like');
    onReactionToggled();
  };

  const handleDislike = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await toggleCommentReaction(contentId, ratingId, comment.id, user?.uid, 'dislike');
    onReactionToggled();
  };

  return (
    <View style={styles.commentRow}>
      <View style={{ flex: 1 }}>
        <Text style={typography.caption}>
          <Text style={{ fontWeight: '700', color: colors.textPrimary }}>{comment.userName}: </Text>
          {comment.text}
        </Text>
      </View>
      <View style={styles.reactionRow}>
        <TouchableOpacity onPress={handleLike} style={styles.reactionBtn}>
          <Animated.View style={{ transform: [{ scale: likeScale }] }}>
            <Ionicons name={iLiked ? 'thumbs-up' : 'thumbs-up-outline'} size={14}
              color={iLiked ? colors.accentBlue : colors.textSecondary} />
          </Animated.View>
          {likedBy.length > 0 && (
            <Text style={[styles.reactionCount, iLiked && { color: colors.accentBlue }]}>{likedBy.length}</Text>
          )}
        </TouchableOpacity>
        <TouchableOpacity onPress={handleDislike} style={styles.reactionBtn}>
          <Ionicons name={iDisliked ? 'thumbs-down' : 'thumbs-down-outline'} size={14}
            color={iDisliked ? colors.starLost : colors.textSecondary} />
          {dislikedBy.length > 0 && (
            <Text style={[styles.reactionCount, iDisliked && { color: colors.starLost }]}>{dislikedBy.length}</Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

// ─── Review card ──────────────────────────────────────────────────────────────
function ReviewCard({ rating, contentId, isMine, onEdited, navigation }) {
  const [commentText, setCommentText] = useState('');
  const [comments, setComments] = useState([]);
  const [showComments, setShowComments] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(rating.review || '');
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(16)).current;
  const likeScale = useRef(new Animated.Value(1)).current;
  const dislikeScale = useRef(new Animated.Value(1)).current;

  const user = auth.currentUser;
  const likedBy = rating.likedBy || [];
  const dislikedBy = rating.dislikedBy || [];
  const iLiked = likedBy.includes(user?.uid);
  const iDisliked = dislikedBy.includes(user?.uid);

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 350, useNativeDriver: true }),
      Animated.timing(slideAnim, { toValue: 0, duration: 350, useNativeDriver: true }),
    ]).start();
  }, []);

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
    await editRating(contentId, rating.id, { review: editText.trim() || null });
    setEditing(false);
    onEdited();
  };

  const handleLikeReview = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    playLikeSound();
    Animated.sequence([
      Animated.spring(likeScale, { toValue: 1.4, useNativeDriver: true, speed: 80 }),
      Animated.spring(likeScale, { toValue: 1, useNativeDriver: true, speed: 30 }),
    ]).start();
    await toggleReviewReaction(contentId, rating.id, user?.uid, 'like');
    onEdited();
  };

  const handleDislikeReview = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Animated.sequence([
      Animated.spring(dislikeScale, { toValue: 1.4, useNativeDriver: true, speed: 80 }),
      Animated.spring(dislikeScale, { toValue: 1, useNativeDriver: true, speed: 30 }),
    ]).start();
    await toggleReviewReaction(contentId, rating.id, user?.uid, 'dislike');
    onEdited();
  };

  return (
    <Animated.View style={[styles.reviewCard, { opacity: fadeAnim, transform: [{ translateY: slideAnim }] }]}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <TouchableOpacity onPress={() => navigation.navigate('PublicProfile', { userId: rating.userId, userName: rating.userName })}>
          <Text style={[typography.body, { fontWeight: '700', color: colors.accentBlue }]}>
            {rating.userName}
          </Text>
        </TouchableOpacity>
        <RatingBadge rating={rating.stars} size="sm" />
      </View>

      <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs, flexWrap: 'wrap' }}>
        {rating.oneWord && <Text style={styles.tag}>"{rating.oneWord}"</Text>}
        {rating.recommend && <Text style={styles.tag}>{rating.recommend}</Text>}
        {rating.edited && <Text style={typography.caption}>(edited)</Text>}
      </View>

      {editing ? (
        <>
          <TextInput style={styles.editInput} multiline value={editText} onChangeText={setEditText} />
          <TouchableOpacity onPress={saveEdit}>
            <Text style={{ color: colors.accentBlue, marginTop: spacing.xs }}>Save</Text>
          </TouchableOpacity>
        </>
      ) : (
        rating.review && (
          <Text style={[typography.body, { marginTop: spacing.sm, lineHeight: 22 }]}>{rating.review}</Text>
        )
      )}

      <View style={styles.reviewActionsRow}>
        <View style={styles.reviewReactions}>
          <TouchableOpacity onPress={handleLikeReview} style={styles.reactionBtn}>
            <Animated.View style={{ transform: [{ scale: likeScale }] }}>
              <Ionicons name={iLiked ? 'thumbs-up' : 'thumbs-up-outline'} size={16}
                color={iLiked ? colors.accentBlue : colors.textSecondary} />
            </Animated.View>
            {likedBy.length > 0 && (
              <Text style={[styles.reactionCount, iLiked && { color: colors.accentBlue }]}>{likedBy.length}</Text>
            )}
          </TouchableOpacity>
          <TouchableOpacity onPress={handleDislikeReview} style={styles.reactionBtn}>
            <Animated.View style={{ transform: [{ scale: dislikeScale }] }}>
              <Ionicons name={iDisliked ? 'thumbs-down' : 'thumbs-down-outline'} size={16}
                color={iDisliked ? colors.starLost : colors.textSecondary} />
            </Animated.View>
            {dislikedBy.length > 0 && (
              <Text style={[styles.reactionCount, iDisliked && { color: colors.starLost }]}>{dislikedBy.length}</Text>
            )}
          </TouchableOpacity>
        </View>

        <View style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center' }}>
          {isMine && !editing && (
            <TouchableOpacity onPress={() => { Haptics.selectionAsync(); setEditing(true); }}>
              <Text style={{ color: colors.accentBlue, fontSize: 13 }}>Edit</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity onPress={toggleComments} style={styles.commentToggle}>
            <Ionicons name="chatbubble-outline" size={16} color={colors.textSecondary} />
            {comments.length > 0 && <Text style={styles.reactionCount}>{comments.length}</Text>}
          </TouchableOpacity>
        </View>
      </View>

      {showComments && (
        <View style={styles.commentsBox}>
          {comments.map((c) => (
            <CommentRow key={c.id} comment={c} contentId={contentId} ratingId={rating.id} onReactionToggled={loadComments} />
          ))}
          <View style={{ flexDirection: 'row', marginTop: spacing.xs }}>
            <TextInput
              style={styles.commentInput}
              placeholder="Add a comment…"
              placeholderTextColor={colors.textSecondary}
              value={commentText}
              onChangeText={setCommentText}
            />
            <TouchableOpacity onPress={submitComment} style={styles.commentSend}>
              <Text style={{ color: colors.accentBlue, fontWeight: '700' }}>Send</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </Animated.View>
  );
}


// ─── Main screen ──────────────────────────────────────────────────────────────
export default function ContentDetailScreen({ route, navigation }) {
  const { contentId } = route.params;
  const [content, setContent] = useState(null);
  const [ratings, setRatings] = useState([]);
  const [modalVisible, setModalVisible] = useState(false);
  const [editingRating, setEditingRating] = useState(false);
  const [inWatchlist, setInWatchlist] = useState(false);
  const [watchlistLoading, setWatchlistLoading] = useState(false);
  const [tmdbDetails, setTmdbDetails] = useState(null);
  const [overviewExpanded, setOverviewExpanded] = useState(false);
  const [addingRecId, setAddingRecId] = useState(null);
  const [galleryIndex, setGalleryIndex] = useState(0);

  // Animations
  const heroOpacity = useRef(new Animated.Value(0)).current;
  const heroScale = useRef(new Animated.Value(1.04)).current;
  const bodyOpacity = useRef(new Animated.Value(0)).current;
  const bodySlide = useRef(new Animated.Value(28)).current;

  const user = auth.currentUser;
  const myRating = ratings.find((r) => r.userId === user?.uid);
  const avgStars = ratings.length
    ? parseFloat((ratings.reduce((sum, r) => sum + r.stars, 0) / ratings.length).toFixed(1))
    : null;

  const animateIn = useCallback(() => {
    Animated.sequence([
      Animated.parallel([
        Animated.timing(heroOpacity, { toValue: 1, duration: 450, useNativeDriver: true }),
        Animated.timing(heroScale, { toValue: 1, duration: 450, useNativeDriver: true }),
      ]),
      Animated.parallel([
        Animated.timing(bodyOpacity, { toValue: 1, duration: 400, useNativeDriver: true }),
        Animated.timing(bodySlide, { toValue: 0, duration: 380, useNativeDriver: true }),
      ]),
    ]).start();
  }, []);

  const load = useCallback(async () => {
    const [c, r, wl] = await Promise.all([
      getContentById(contentId),
      getRatingsForContent(contentId),
      user ? isInWatchlist(user.uid, contentId) : Promise.resolve(false),
    ]);
    setContent(c);
    setRatings(r);
    setInWatchlist(wl);
    animateIn();

    if (c?.tmdbId) {
      getTMDbDetails(c.tmdbId, c.mediaType || 'movie').then((d) => {
        if (d) setTmdbDetails(d);
      });
    }
  }, [contentId]);

  useEffect(() => { load(); }, [load]);

  // Delete button for content owner
  useEffect(() => {
    if (!content || content.addedBy !== user?.uid) return;
    navigation.setOptions({
      headerRight: () => (
        <TouchableOpacity
          style={{ marginRight: spacing.md }}
          onPress={() =>
            Alert.alert('Delete content', `Remove "${content.name}" and all its ratings?`, [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Delete',
                style: 'destructive',
                onPress: async () => { await deleteContent(contentId); navigation.goBack(); },
              },
            ])
          }
        >
          <Ionicons name="trash-outline" size={22} color={colors.starLost} />
        </TouchableOpacity>
      ),
    });
  }, [content, navigation]);

  const submitRating = async ({ stars, oneWord, recommend, review }) => {
    setModalVisible(false);
    setEditingRating(false);
    try {
      if (editingRating && myRating) {
        await editRating(contentId, myRating.id, { stars, oneWord, recommend, review });
      } else {
        await addRating({ contentId, userId: user?.uid, userName: user?.displayName || 'Someone', stars, oneWord, recommend, review });
        await logActivity({
          type: 'rated', userId: user?.uid, userName: user?.displayName || 'Someone',
          contentId, contentName: content?.name, extra: { stars },
        });
      }
      await load();
    } catch (err) {
      Alert.alert('Failed to save rating', err.message);
    }
  };

  const toggleWatchlist = async () => {
    if (!user || watchlistLoading) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setWatchlistLoading(true);
    try {
      if (inWatchlist) {
        await removeFromWatchlist(user.uid, contentId);
        setInWatchlist(false);
      } else {
        await addToWatchlist(user.uid, { contentId, contentName: content?.name, thumbnailUrl: content?.thumbnailUrl });
        setInWatchlist(true);
      }
    } finally {
      setWatchlistLoading(false);
    }
  };

  const openTrailer = () => {
    if (!tmdbDetails?.trailerKey) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Linking.openURL(`https://www.youtube.com/watch?v=${tmdbDetails.trailerKey}`);
  };

  // Tapping a recommended title: if it's already in the library, jump to it;
  // otherwise add it fresh (same pattern as the TMDb search screen).
  const handleSelectRecommendation = async (item) => {
    setAddingRecId(item.tmdbId);
    try {
      const existing = await getContentByTmdbId(item.tmdbId);
      if (existing) {
        navigation.push('ContentDetail', { contentId: existing.id });
        return;
      }
      const ref = await addContent({
        name: item.name,
        thumbnailUrl: item.posterUrl,
        year: item.year ? Number(item.year) : null,
        genres: item.genres || [],
        addedBy: user?.uid,
        tmdbId: item.tmdbId,
        overview: item.overview || null,
        mediaType: item.mediaType || null,
      });
      await logActivity({
        type: 'added_content',
        userId: user?.uid,
        userName: user?.displayName || 'Someone',
        contentId: ref.id,
        contentName: item.name,
      });
      navigation.push('ContentDetail', { contentId: ref.id });
    } catch (err) {
      Alert.alert('Failed to add', err.message);
    } finally {
      setAddingRecId(null);
    }
  };

  if (!content) return <View style={styles.container} />;

  const heroImageUri = tmdbDetails?.backdropUrl || content.thumbnailUrl;
  const overview = content.overview;
  const OVERVIEW_LIMIT = 140;
  const overviewTrimmed = overview && overview.length > OVERVIEW_LIMIT && !overviewExpanded
    ? overview.slice(0, OVERVIEW_LIMIT).trimEnd() + '…'
    : overview;

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: 60 }}>

      {/* ── Hero ── */}
      <Animated.View style={{ opacity: heroOpacity, transform: [{ scale: heroScale }] }}>
        <View style={styles.heroWrap}>
          {heroImageUri ? (
            <Image source={{ uri: heroImageUri }} style={styles.heroImage} resizeMode="cover" />
          ) : (
            <View style={[styles.heroImage, styles.heroPlaceholder]}>
              <Ionicons name="film-outline" size={64} color={colors.textSecondary} />
            </View>
          )}
          <LinearGradient
            colors={['rgba(8,15,26,0.1)', 'rgba(8,15,26,0.55)', colors.background]}
            locations={[0, 0.55, 1]}
            style={StyleSheet.absoluteFillObject}
          />
          {/* Watchlist button */}
          <TouchableOpacity onPress={toggleWatchlist} style={styles.heroBookmark}>
            <Ionicons
              name={inWatchlist ? 'bookmark' : 'bookmark-outline'}
              size={24}
              color={inWatchlist ? colors.accentBlue : '#fff'}
            />
          </TouchableOpacity>
          {/* TMDb score badge overlay */}
          {(tmdbDetails?.tmdbRating || content.tmdbRating) && (
            <View style={styles.tmdbBadge}>
              <Ionicons name="star" size={11} color="#01b4e4" />
              <Text style={styles.tmdbBadgeText}>{tmdbDetails?.tmdbRating ?? content.tmdbRating}</Text>
              <Text style={[styles.tmdbBadgeText, { fontSize: 10, color: '#01b4e4aa' }]}>TMDb</Text>
            </View>
          )}
          {/* Title overlay */}
          <View style={styles.heroBottom}>
            <Text style={styles.heroTitle} numberOfLines={2}>{content.name}</Text>
            <Text style={styles.heroMeta}>
              {content.year}{content.genres?.length ? ` · ${content.genres.slice(0, 3).join(', ')}` : ''}
            </Text>
          </View>
        </View>
      </Animated.View>

      {/* ── Body ── */}
      <Animated.View style={[{ opacity: bodyOpacity, transform: [{ translateY: bodySlide }] }, { paddingHorizontal: spacing.lg }]}>

        {/* Info pills */}
        <View style={styles.pillsRow}>
          {tmdbDetails?.contentRating && <InfoPill icon="shield-checkmark-outline" label={tmdbDetails.contentRating} />}
          {tmdbDetails?.runtimeLabel && <InfoPill icon="time-outline" label={tmdbDetails.runtimeLabel} />}
          {tmdbDetails?.status && tmdbDetails.status !== 'Released' && <InfoPill icon="radio-outline" label={tmdbDetails.status} />}
          {tmdbDetails?.originalLanguage && tmdbDetails.originalLanguage !== 'EN' && (
            <InfoPill icon="language-outline" label={tmdbDetails.originalLanguage} />
          )}
        </View>

        {/* Tagline */}
        {tmdbDetails?.tagline ? (
          <Text style={styles.tagline}>"{tmdbDetails.tagline}"</Text>
        ) : null}

        {/* Scores row: TMDb vs Group */}
        {(tmdbDetails?.tmdbRating || avgStars != null) && (
          <View style={styles.scoresRow}>
            {tmdbDetails?.tmdbRating && (
              <View style={styles.scoreCard}>
                <View style={styles.scoreLabel}>
                  <Ionicons name="star" size={13} color="#01b4e4" />
                  <Text style={[styles.scoreLabelText, { color: '#01b4e4' }]}>TMDb</Text>
                </View>
                <Text style={styles.scoreNumber}>{tmdbDetails.tmdbRating}</Text>
                {tmdbDetails.tmdbVotes ? (
                  <Text style={typography.caption}>{tmdbDetails.tmdbVotes >= 1000
                    ? `${(tmdbDetails.tmdbVotes / 1000).toFixed(0)}K votes`
                    : `${tmdbDetails.tmdbVotes} votes`}</Text>
                ) : null}
              </View>
            )}
            {avgStars != null && (
              <View style={[styles.scoreCard, { borderColor: colors.borderGlow }]}>
                <View style={styles.scoreLabel}>
                  <Ionicons name="people" size={13} color={colors.accentBlue} />
                  <Text style={[styles.scoreLabelText, { color: colors.accentBlue }]}>Group</Text>
                </View>
                <Text style={[styles.scoreNumber, { color: colors.accentBlue }]}>{avgStars}</Text>
                <Text style={typography.caption}>{ratings.length} rating{ratings.length !== 1 ? 's' : ''}</Text>
              </View>
            )}
          </View>
        )}

        {/* Overview */}
        {overview ? (
          <View style={styles.section}>
            <Text style={typography.h2}>Overview</Text>
            <Text style={[typography.body, { marginTop: spacing.sm, lineHeight: 22, color: colors.textSecondary }]}>
              {overviewTrimmed}
            </Text>
            {overview.length > OVERVIEW_LIMIT && (
              <TouchableOpacity onPress={() => setOverviewExpanded(!overviewExpanded)} style={{ marginTop: spacing.xs }}>
                <Text style={{ color: colors.accentBlue, fontSize: 13 }}>
                  {overviewExpanded ? 'Show less' : 'Read more'}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        ) : null}

        {/* Keywords */}
        {tmdbDetails?.keywords?.length > 0 && (
          <View style={styles.section}>
            <View style={styles.keywordsRow}>
              {tmdbDetails.keywords.map((k) => (
                <View key={k} style={styles.keywordChip}>
                  <Text style={styles.keywordText}>{k}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Trailer button */}
        {tmdbDetails?.trailerKey && (
          <PressableScale onPress={openTrailer} style={{ marginBottom: spacing.lg }}>
            <LinearGradient
              colors={['#cc0000', '#ff1a1a']}
              style={styles.trailerBtn}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
            >
              <Ionicons name="logo-youtube" size={22} color="#fff" />
              <Text style={styles.trailerBtnText}>Watch Trailer</Text>
              <Ionicons name="open-outline" size={16} color="rgba(255,255,255,0.7)" />
            </LinearGradient>
          </PressableScale>
        )}

        {/* Photo gallery */}
        {tmdbDetails?.images?.length > 0 && (
          <View style={styles.section}>
            <Text style={[typography.h2, { marginBottom: spacing.sm }]}>Photos</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ marginHorizontal: -spacing.lg }}
              contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}
              onScroll={(e) => {
                const idx = Math.round(e.nativeEvent.contentOffset.x / 220);
                if (idx !== galleryIndex) setGalleryIndex(idx);
              }}
              scrollEventThrottle={32}
            >
              {tmdbDetails.images.map((uri, i) => (
                <Image key={i} source={{ uri }} style={styles.galleryImage} resizeMode="cover" />
              ))}
            </ScrollView>
          </View>
        )}

        {/* Cast */}
        {tmdbDetails?.cast?.length > 0 && (
          <View style={styles.section}>
            <Text style={[typography.h2, { marginBottom: spacing.sm }]}>Cast</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -spacing.lg }} contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
              {tmdbDetails.cast.map((p) => <CastCard key={p.id} person={p} />)}
            </ScrollView>
          </View>
        )}
{/* Rating distribution */}
        <RatingHistogram ratings={ratings} />
        {/* Friends' ratings */}
        {ratings.length > 0 && (
          <View style={styles.section}>
            <Text style={[typography.h2, { marginBottom: spacing.sm }]}>Friends' Ratings</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -spacing.lg }} contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
              {ratings.map((r) => (
                <FriendPill key={r.id} rating={r} isMine={r.userId === user?.uid} navigation={navigation} />
              ))}
            </ScrollView>
          </View>
        )}

        {/* Recommended titles */}
        {tmdbDetails?.recommendations?.length > 0 && (
          <View style={styles.section}>
            <Text style={[typography.h2, { marginBottom: spacing.sm }]}>You Might Also Like</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -spacing.lg }} contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
              {tmdbDetails.recommendations.map((item) => (
                <RecommendationCard
                  key={item.tmdbId}
                  item={item}
                  loading={addingRecId === item.tmdbId}
                  onPress={() => handleSelectRecommendation(item)}
                />
              ))}
            </ScrollView>
          </View>
        )}

        {/* Rate / My rating */}
        <View style={styles.section}>
          {myRating ? (
            <View style={styles.myRatingCard}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <View>
                  <Text style={typography.caption}>Your rating</Text>
                  <RatingBadge rating={myRating.stars} showDenom />
                </View>
                <PressableScale
                  onPress={() => { Haptics.selectionAsync(); setEditingRating(true); setModalVisible(true); }}
                  style={styles.changeRatingBtn}
                >
                  <Ionicons name="pencil-outline" size={14} color={colors.accentBlue} />
                  <Text style={{ color: colors.accentBlue, fontSize: 13, marginLeft: 4 }}>Change</Text>
                </PressableScale>
              </View>
              {myRating.review ? (
                <Text style={[typography.caption, { marginTop: spacing.sm, lineHeight: 19 }]} numberOfLines={2}>
                  {myRating.review}
                </Text>
              ) : null}
            </View>
          ) : (
            <PressableScale
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); setEditingRating(false); setModalVisible(true); }}
            >
              <LinearGradient colors={gradients.blueButton} style={styles.rateButton} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}>
                <Ionicons name="star-outline" size={18} color="#fff" />
                <Text style={styles.rateButtonText}>Rate this</Text>
              </LinearGradient>
            </PressableScale>
          )}
        </View>

      {/* Reviews */}
              <Text style={[typography.h2, { marginBottom: spacing.sm }]}>Reviews ({ratings.length})</Text>
              {ratings.map((r) => (
                <ReviewCard
                  key={r.id}
                  rating={r}
                  contentId={contentId}
                  isMine={r.userId === user?.uid}
                  onEdited={load}
                  navigation={navigation}
                />
              ))}
              {ratings.length === 0 && (
                <Text style={[typography.caption, { marginBottom: spacing.xl }]}>
                  No one has rated this yet — be the first.
                </Text>
              )}
            </Animated.View>

            <RateModal
              visible={modalVisible}
              initialRating={editingRating && myRating ? myRating.stars : 5.0}
              onSubmit={submitRating}
              onCancel={() => { setModalVisible(false); setEditingRating(false); }}
            />
          </ScrollView>
        );
      }

      const styles = StyleSheet.create({
        container: { flex: 1, backgroundColor: colors.background },

        // Hero
        heroWrap: { position: 'relative' },
        heroImage: { width: '100%', height: 280 },
        heroPlaceholder: { backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
        heroBookmark: {
          position: 'absolute', top: 12, right: 14,
          backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: radius.pill,
          padding: 8,
        },
        tmdbBadge: {
          position: 'absolute', top: 12, left: 14,
          flexDirection: 'row', alignItems: 'center', gap: 4,
          backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: radius.pill,
          paddingHorizontal: 10, paddingVertical: 5,
          borderWidth: 1, borderColor: 'rgba(1,180,228,0.4)',
        },
        tmdbBadgeText: { color: '#01b4e4', fontSize: 13, fontWeight: '700' },
        heroBottom: {
          position: 'absolute', bottom: 0, left: 0, right: 0,
          paddingHorizontal: spacing.lg, paddingBottom: spacing.md,
        },
        heroTitle: { fontSize: 26, fontWeight: '800', color: '#fff', letterSpacing: -0.3, textShadowColor: 'rgba(0,0,0,0.6)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4 },
        heroMeta: { fontSize: 13, color: 'rgba(255,255,255,0.65)', marginTop: 2 },

        // Info pills
        pillsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md, marginBottom: spacing.sm },
        infoPill: {
          flexDirection: 'row', alignItems: 'center', gap: 5,
          backgroundColor: colors.surfaceElevated, borderRadius: radius.pill,
          paddingHorizontal: 10, paddingVertical: 5,
          borderWidth: 1, borderColor: colors.border,
        },
        infoPillText: { fontSize: 12, color: colors.textSecondary },

        tagline: { fontSize: 14, color: colors.textSecondary, fontStyle: 'italic', marginBottom: spacing.md },

        // Keywords
        keywordsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
        keywordChip: {
          backgroundColor: 'rgba(62, 166, 255, 0.08)', borderRadius: radius.pill,
          borderWidth: 1, borderColor: 'rgba(62, 166, 255, 0.2)',
          paddingHorizontal: 10, paddingVertical: 5,
        },
        keywordText: { color: colors.accentBlueLight, fontSize: 12 },

        // Scores row
        scoresRow: {
          flexDirection: 'row', gap: spacing.md, marginBottom: spacing.lg,
        },
        scoreCard: {
          flex: 1, backgroundColor: colors.surface, borderRadius: radius.md,
          padding: spacing.md, borderWidth: 1, borderColor: colors.border,
          alignItems: 'center', gap: 2,
        },
        scoreLabel: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 2 },
        scoreLabelText: { fontSize: 11, fontWeight: '700' },
        scoreNumber: { fontSize: 28, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.5 },

        // Sections
        section: { marginBottom: spacing.lg },

        // Trailer
        trailerBtn: {
          flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
          gap: spacing.sm, borderRadius: radius.md, paddingVertical: 13,
          shadowColor: '#cc0000', shadowOpacity: 0.45, shadowRadius: 10,
          elevation: 6,
        },
        trailerBtnText: { color: '#fff', fontWeight: '700', fontSize: 16 },

        // Photo gallery
        galleryImage: {
          width: 220, height: 130, borderRadius: radius.md,
          backgroundColor: colors.surfaceElevated,
        },

        // Cast
        castCard: { alignItems: 'center', width: 80 },
        castPhoto: { width: 64, height: 64, borderRadius: 32, marginBottom: 6, backgroundColor: colors.surfaceElevated },
        castPhotoPlaceholder: { alignItems: 'center', justifyContent: 'center' },
        castName: { fontSize: 12, color: colors.textPrimary, fontWeight: '600', textAlign: 'center' },
        castChar: { fontSize: 11, color: colors.textSecondary, textAlign: 'center', marginTop: 1 },

        // Friends pills
        friendPill: {
          alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.md,
          padding: spacing.sm, borderWidth: 1, borderColor: colors.border, width: 90, gap: 4,
        },
        friendPillMine: { borderColor: colors.borderGlow, backgroundColor: colors.surfaceElevated },
        friendAvatar: {
          width: 36, height: 36, borderRadius: 18, backgroundColor: colors.accentBlueDim,
          alignItems: 'center', justifyContent: 'center',
        },
        friendAvatarMine: { backgroundColor: colors.accentBlue },
        friendAvatarText: { color: '#fff', fontWeight: '700', fontSize: 15 },
        friendPillName: { fontSize: 12, color: colors.textSecondary, textAlign: 'center' },
        friendPillTag: { fontSize: 10, color: colors.success, fontWeight: '600', textAlign: 'center' },

        // Recommendation cards
        recCard: { width: 110 },
        recPoster: {
          width: 110, height: 150, borderRadius: radius.md,
          backgroundColor: colors.surfaceElevated, marginBottom: 6,
        },
        recPosterPlaceholder: { alignItems: 'center', justifyContent: 'center' },
        recLoadingOverlay: {
          position: 'absolute', top: 0, left: 0, width: 110, height: 150,
          borderRadius: radius.md, backgroundColor: 'rgba(0,0,0,0.5)',
          alignItems: 'center', justifyContent: 'center',
        },
        recName: { fontSize: 12, color: colors.textPrimary, fontWeight: '600' },
        recRatingRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 2 },
        recRatingText: { color: '#01b4e4', fontSize: 11, fontWeight: '600' },

        // Rating section
        myRatingCard: {
          backgroundColor: colors.surface, borderRadius: radius.md,
          padding: spacing.md, borderWidth: 1, borderColor: colors.borderGlow,
        },
        changeRatingBtn: {
          flexDirection: 'row', alignItems: 'center', backgroundColor: colors.accentBlueDim,
          paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radius.pill,
        },
        rateButton: {
          flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
          gap: spacing.sm, borderRadius: radius.md, paddingVertical: 14,
          shadowColor: colors.accentBlue, shadowOpacity: 0.4, shadowRadius: 10, elevation: 5,
        },
        rateButtonText: { color: '#fff', fontWeight: '700', fontSize: 16 },

        // Review cards
        reviewCard: {
          backgroundColor: colors.surface, borderRadius: radius.md,
          padding: spacing.md, marginBottom: spacing.md,
          borderWidth: 1, borderColor: colors.border,
        },
        reviewActionsRow: {
  flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
  marginTop: spacing.sm,
},
reviewReactions: { flexDirection: 'row', gap: spacing.md },
commentToggle: { flexDirection: 'row', alignItems: 'center', gap: 4 },
        tag: {
          backgroundColor: colors.surfaceElevated, color: colors.textSecondary,
          fontSize: 12, paddingVertical: 2, paddingHorizontal: 8, borderRadius: radius.pill,
        },
        editInput: {
          backgroundColor: colors.surfaceElevated, borderRadius: radius.sm,
          padding: spacing.sm, color: colors.textPrimary, marginTop: spacing.sm,
          minHeight: 80, textAlignVertical: 'top',
        },

        // Comments
        commentsBox: { marginTop: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
        commentRow: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: spacing.sm, gap: spacing.sm },
        reactionRow: { flexDirection: 'row', gap: 4, alignItems: 'center' },
        reactionBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, padding: 4 },
        reactionCount: { fontSize: 11, color: colors.textSecondary },
        commentInput: {
          flex: 1, backgroundColor: colors.surfaceElevated, borderRadius: radius.sm,
          padding: spacing.sm, color: colors.textPrimary, marginRight: spacing.sm,
        },
        commentSend: { justifyContent: 'center' },
      });
