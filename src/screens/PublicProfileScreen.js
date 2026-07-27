import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Image,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { colors, spacing, radius, typography } from '../theme/theme';
import RatingBadge from '../components/RatingBadge';
import { getUserRatings, getWatchlist } from '../services/db';
import { auth } from '../services/firebase';

const TABS = ['Rated', 'Recommended', 'Reviews', 'In Common', 'Watchlist'];

export default function PublicProfileScreen({ route, navigation }) {
  const { userId, userName } = route.params;
  const me = auth.currentUser;
  const isOwnProfile = me?.uid === userId;

  const [allRatings, setAllRatings] = useState([]);
  const [myRatings, setMyRatings] = useState([]);
  const [watchlist, setWatchlist] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('Rated');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [theirs, mine, wl] = await Promise.all([
        getUserRatings(userId),
        isOwnProfile ? Promise.resolve([]) : getUserRatings(me?.uid),
        getWatchlist(userId),
      ]);
      setAllRatings(theirs);
      setMyRatings(mine);
      setWatchlist(wl);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  const recommended = allRatings.filter(({ rating }) =>
    rating.recommend === 'Definitely' || rating.recommend === 'Yeah'
  );
  const withReviews = allRatings.filter(({ rating }) => rating.review);
  const inCommon = allRatings
    .map(({ content, rating }) => {
      const mine = myRatings.find((r) => r.content.id === content.id);
      return mine ? { content, theirRating: rating, myRating: mine.rating } : null;
    })
    .filter(Boolean);

  const goToContent = (contentId) => navigation.navigate('ContentDetail', { contentId });

  if (loading) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator color={colors.accentBlue} />
      </View>
    );
  }

  const RatedItem = ({ content, rating }) => (
    <TouchableOpacity style={styles.row} onPress={() => goToContent(content.id)}>
      {content.thumbnailUrl ? (
        <Image source={{ uri: content.thumbnailUrl }} style={styles.thumb} />
      ) : (
        <View style={[styles.thumb, styles.thumbPlaceholder]}>
          <Text style={{ color: colors.textSecondary }}>{content.name?.[0] ?? '?'}</Text>
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={[typography.body, { fontWeight: '600' }]} numberOfLines={1}>{content.name}</Text>
        <Text style={typography.caption}>{content.year}</Text>
        <View style={{ marginTop: 4 }}>
          <RatingBadge rating={rating.stars} size="sm" />
        </View>
      </View>
    </TouchableOpacity>
  );

  const ReviewItem = ({ content, rating }) => (
    <TouchableOpacity style={styles.reviewCard} onPress={() => goToContent(content.id)}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: spacing.xs }}>
        <Text style={[typography.body, { fontWeight: '600', flex: 1 }]} numberOfLines={1}>{content.name}</Text>
        <RatingBadge rating={rating.stars} size="sm" />
      </View>
      {rating.oneWord && <Text style={styles.tag}>"{rating.oneWord}"</Text>}
      <Text style={[typography.body, { marginTop: spacing.xs, lineHeight: 21 }]} numberOfLines={4}>
        {rating.review}
      </Text>
    </TouchableOpacity>
  );

  const InCommonItem = ({ content, theirRating, myRating }) => (
    <TouchableOpacity style={styles.inCommonCard} onPress={() => goToContent(content.id)}>
      <Text style={[typography.body, { fontWeight: '700', marginBottom: spacing.sm }]} numberOfLines={1}>
        {content.name}
      </Text>
      <View style={styles.inCommonRow}>
        <View style={styles.inCommonSide}>
          <Text style={typography.caption}>You</Text>
          <View style={{ marginTop: 4 }}><RatingBadge rating={myRating.stars} size="sm" /></View>
          {myRating.review ? (
            <Text style={[typography.caption, { marginTop: 6, lineHeight: 18 }]} numberOfLines={3}>{myRating.review}</Text>
          ) : null}
        </View>
        <View style={styles.divider} />
        <View style={styles.inCommonSide}>
          <Text style={typography.caption}>{userName}</Text>
          <View style={{ marginTop: 4 }}><RatingBadge rating={theirRating.stars} size="sm" /></View>
          {theirRating.review ? (
            <Text style={[typography.caption, { marginTop: 6, lineHeight: 18 }]} numberOfLines={3}>{theirRating.review}</Text>
          ) : null}
        </View>
      </View>
    </TouchableOpacity>
  );

  const WatchlistItem = ({ item }) => (
    <TouchableOpacity style={styles.row} onPress={() => goToContent(item.contentId)}>
      {item.thumbnailUrl ? (
        <Image source={{ uri: item.thumbnailUrl }} style={styles.thumb} />
      ) : (
        <View style={[styles.thumb, styles.thumbPlaceholder]}>
          <Text style={{ color: colors.textSecondary }}>{item.contentName?.[0] ?? '?'}</Text>
        </View>
      )}
      <Text style={[typography.body, { fontWeight: '600', flex: 1 }]} numberOfLines={2}>
        {item.contentName}
      </Text>
    </TouchableOpacity>
  );

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{userName?.[0]?.toUpperCase() ?? '?'}</Text>
        </View>
        <Text style={typography.h1}>{userName}</Text>
        <Text style={[typography.caption, { marginTop: 2 }]}>
          {allRatings.length} rated · {recommended.length} recommended · {watchlist.length} on watchlist
        </Text>
      </View>

      {/* Tabs */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabBar}
        contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.sm, paddingVertical: spacing.sm }}
      >
        {TABS.map((t) => (
          <TouchableOpacity
            key={t}
            onPress={() => setTab(t)}
            style={[styles.tab, tab === t && styles.tabActive]}
          >
            <Text style={[styles.tabText, tab === t && styles.tabTextActive]}>{t}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Content */}
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.md }}>
        {tab === 'Rated' && (
          allRatings.length > 0
            ? allRatings.map(({ content, rating }) => <RatedItem key={content.id} content={content} rating={rating} />)
            : <Text style={typography.caption}>No ratings yet.</Text>
        )}
        {tab === 'Recommended' && (
          recommended.length > 0
            ? recommended.map(({ content, rating }) => <RatedItem key={content.id} content={content} rating={rating} />)
            : <Text style={typography.caption}>Nothing marked as recommended yet.</Text>
        )}
        {tab === 'Reviews' && (
          withReviews.length > 0
            ? withReviews.map(({ content, rating }) => <ReviewItem key={content.id} content={content} rating={rating} />)
            : <Text style={typography.caption}>No written reviews yet.</Text>
        )}
        {tab === 'In Common' && !isOwnProfile && (
          inCommon.length > 0
            ? inCommon.map(({ content, theirRating, myRating }) =>
                <InCommonItem key={content.id} content={content} theirRating={theirRating} myRating={myRating} />
              )
            : <Text style={typography.caption}>You haven't both rated any of the same titles yet.</Text>
        )}
        {tab === 'In Common' && isOwnProfile && (
          <Text style={typography.caption}>View someone else's profile to see what you both rated.</Text>
        )}
        {tab === 'Watchlist' && (
          watchlist.length > 0
            ? watchlist.map((item) => <WatchlistItem key={item.contentId} item={item} />)
            : <Text style={typography.caption}>
                {isOwnProfile ? "You haven't added anything to your watchlist yet." : `${userName}'s watchlist is empty.`}
              </Text>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: {
    alignItems: 'center',
    padding: spacing.lg,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.accentBlueDim,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
    borderWidth: 2,
    borderColor: colors.borderGlow,
  },
  avatarText: { color: colors.textPrimary, fontSize: 28, fontWeight: '700' },
  tabBar: { flexGrow: 0, borderBottomWidth: 1, borderBottomColor: colors.border },
  tab: {
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tabActive: { backgroundColor: colors.accentBlueDim, borderColor: colors.accentBlue },
  tabText: { color: colors.textSecondary, fontSize: 13 },
  tabTextActive: { color: colors.textPrimary, fontWeight: '600' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  thumb: { width: 52, height: 72, borderRadius: radius.sm, backgroundColor: colors.surfaceElevated },
  thumbPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  reviewCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tag: {
    alignSelf: 'flex-start',
    backgroundColor: colors.surfaceElevated,
    color: colors.textSecondary,
    fontSize: 12,
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: radius.pill,
    marginBottom: spacing.xs,
  },
  inCommonCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  inCommonRow: { flexDirection: 'row', gap: spacing.md },
  inCommonSide: { flex: 1 },
  divider: { width: 1, backgroundColor: colors.border },
});
