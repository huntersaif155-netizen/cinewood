import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  View, Text, FlatList, Image, TouchableOpacity,
  StyleSheet, RefreshControl, Animated,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, gradients, spacing, radius, typography } from '../theme/theme';
import { getAllContent, getRecentActivity } from '../services/db';
import RatingBadge from '../components/RatingBadge';

// Animated card with staggered fade + slide-up entrance
function ContentCard({ item, onPress, index }) {
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(20)).current;
  const scaleAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1, duration: 380,
        delay: Math.min(index * 55, 500),
        useNativeDriver: true,
      }),
      Animated.timing(slideAnim, {
        toValue: 0, duration: 340,
        delay: Math.min(index * 55, 500),
        useNativeDriver: true,
      }),
    ]).start();
  }, []);

  const pressIn = () =>
    Animated.spring(scaleAnim, { toValue: 0.95, useNativeDriver: true, speed: 80, bounciness: 4 }).start();
  const pressOut = () =>
    Animated.spring(scaleAnim, { toValue: 1, useNativeDriver: true, speed: 30, bounciness: 6 }).start();

  return (
    <Animated.View style={[
      styles.cardWrapper,
      { opacity: fadeAnim, transform: [{ translateY: slideAnim }, { scale: scaleAnim }] },
    ]}>
      <TouchableOpacity
        style={styles.card}
        onPress={() => { Haptics.selectionAsync(); onPress(); }}
        onPressIn={pressIn}
        onPressOut={pressOut}
        activeOpacity={1}
      >
        {item.thumbnailUrl ? (
          <Image source={{ uri: item.thumbnailUrl }} style={styles.thumb} />
        ) : (
          <View style={[styles.thumb, styles.thumbPlaceholder]}>
            <Ionicons name="film-outline" size={32} color={colors.textSecondary} />
          </View>
        )}
        {item.avgRating != null && (
          <View style={styles.thumbBadge}>
            <RatingBadge rating={item.avgRating} size="sm" />
          </View>
        )}
        <Text style={[typography.body, { fontWeight: '600', marginTop: spacing.xs }]} numberOfLines={1}>
          {item.name}
        </Text>
        <Text style={[typography.caption, { marginTop: 2 }]}>
          {item.year}{item.genres?.length > 0 ? ` · ${item.genres.slice(0, 1).join(', ')}` : ''}
        </Text>
      </TouchableOpacity>
    </Animated.View>
  );
}

export default function HomeScreen({ navigation }) {
  const [content, setContent] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  // Header fade-in
  const headerAnim = useRef(new Animated.Value(0)).current;

  const load = useCallback(async () => {
    const [c, a] = await Promise.all([getAllContent(), getRecentActivity()]);
    setContent(c);
    setUnreadCount(a.length);
    Animated.timing(headerAnim, { toValue: 1, duration: 400, useNativeDriver: true }).start();
  }, []);

  useEffect(() => { load(); }, [load]);

  // Animate bell badge when unread count changes
  const bellScale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (unreadCount > 0) {
      Animated.sequence([
        Animated.spring(bellScale, { toValue: 1.3, useNativeDriver: true, speed: 60 }),
        Animated.spring(bellScale, { toValue: 1, useNativeDriver: true, speed: 30 }),
      ]).start();
    }
  }, [unreadCount]);

  useEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginRight: spacing.md }}>
          <TouchableOpacity
            onPress={() => { Haptics.selectionAsync(); navigation.navigate('TMDbSearch'); }}
          >
            <Ionicons name="search-outline" size={22} color={colors.textPrimary} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => { Haptics.selectionAsync(); navigation.navigate('Notifications'); }}
            style={{ position: 'relative' }}
          >
            <Animated.View style={{ transform: [{ scale: bellScale }] }}>
              <Ionicons name="notifications-outline" size={24} color={colors.textPrimary} />
            </Animated.View>
            {unreadCount > 0 && (
              <View style={styles.bellBadge}>
                <Text style={styles.bellBadgeText}>{unreadCount > 99 ? '99+' : unreadCount}</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      ),
    });
  }, [navigation, unreadCount]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  return (
    <View style={styles.container}>
      <FlatList
        ListHeaderComponent={
          <Animated.View style={[styles.listHeader, { opacity: headerAnim }]}>
            <Text style={typography.h1}>Library</Text>
            <Text style={[typography.caption, { marginTop: 2, marginBottom: spacing.lg }]}>
              {content.length} title{content.length !== 1 ? 's' : ''} in the collection
            </Text>
          </Animated.View>
        }
        data={content}
        keyExtractor={(item) => item.id}
        numColumns={2}
        columnWrapperStyle={{ gap: spacing.md }}
        contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: 100 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accentBlue} />
        }
        renderItem={({ item, index }) => (
          <ContentCard
            item={item}
            index={index}
            onPress={() => navigation.navigate('ContentDetail', { contentId: item.id })}
          />
        )}
        ListEmptyComponent={
          <Animated.View style={[styles.emptyState, { opacity: headerAnim }]}>
            <Ionicons name="film-outline" size={48} color={colors.textSecondary} />
            <Text style={[typography.body, { marginTop: spacing.md, color: colors.textSecondary, textAlign: 'center' }]}>
              Nothing here yet.{'\n'}Tap 🔍 to search or + to add manually.
            </Text>
          </Animated.View>
        }
      />

      {/* FAB */}
      <TouchableOpacity
        style={styles.fab}
        onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); navigation.navigate('AddContent'); }}
        activeOpacity={0.85}
      >
        <LinearGradient colors={gradients.fab} style={styles.fabGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>
          <Ionicons name="add" size={32} color="#fff" />
        </LinearGradient>
      </TouchableOpacity>
    </View>
  );
}

const FAB_SIZE = 60;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  listHeader: { marginBottom: spacing.sm },
  cardWrapper: { flex: 1 },
  card: {
    flex: 1, backgroundColor: colors.surface, borderRadius: radius.md,
    padding: spacing.sm, borderWidth: 1, borderColor: colors.border, overflow: 'hidden',
  },
  thumb: {
    width: '100%', height: 150, borderRadius: radius.sm,
    backgroundColor: colors.surfaceElevated,
  },
  thumbPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  thumbBadge: { position: 'absolute', top: spacing.sm + 4, right: spacing.sm + 4 },
  emptyState: { alignItems: 'center', paddingTop: spacing.xl * 2 },
  fab: {
    position: 'absolute', bottom: 28, right: 24,
    width: FAB_SIZE, height: FAB_SIZE, borderRadius: FAB_SIZE / 2,
    shadowColor: colors.accentBlue, shadowOpacity: 0.55, shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 }, elevation: 10,
  },
  fabGradient: {
    width: FAB_SIZE, height: FAB_SIZE, borderRadius: FAB_SIZE / 2,
    alignItems: 'center', justifyContent: 'center',
  },
  bellBadge: {
    position: 'absolute', top: -4, right: -4, backgroundColor: colors.starLost,
    borderRadius: radius.pill, minWidth: 16, height: 16,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3,
  },
  bellBadgeText: { color: '#fff', fontSize: 10, fontWeight: '700' },
});
