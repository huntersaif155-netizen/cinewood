import React, { useState, useCallback } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, Modal } from 'react-native';
import { Trash2, AlertTriangle, CheckCircle2 } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import { useThemeColors } from '../theme/palette';
import { shadow, TYPOGRAPHY } from '../theme/tokens';
import { getUserRatings, getWatchlist, clearUserLibrary } from '../services/db';
import { recomputeAndPersistBadgeStats, evaluateBadgeProgress } from '../services/badges';
import { auth } from '../services/firebase';
import { PROFILE_CACHE_KEY } from './ProfileScreen';

export default function CinewoodLibraryScreen() {
  const colors = useThemeColors();
  const [loading, setLoading] = useState(true);
  const [ratingsCount, setRatingsCount] = useState(0);
  const [watchlistCount, setWatchlistCount] = useState(0);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [cleared, setCleared] = useState(false);

  const load = useCallback(async () => {
    const user = auth.currentUser;
    if (!user) return;
    setLoading(true);
    try {
      const [ratings, watchlist] = await Promise.all([
        getUserRatings(user.uid),
        getWatchlist(user.uid),
      ]);
      setRatingsCount(ratings.length);
      setWatchlistCount(watchlist.length);
      setCleared(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const handleClearAll = async () => {
    const user = auth.currentUser;
    if (!user) return;
    setConfirmVisible(false);
    setClearing(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    try {
      await clearUserLibrary(user.uid);
      // Every rating/watchlist-derived badge needs to silently re-lock now
      // that there's nothing left to back it — same recompute the
      // single-item remove flow uses (see services/badges.js), just
      // triggered here instead.
      recomputeAndPersistBadgeStats(user.uid).then((stats) => stats && evaluateBadgeProgress(user.uid, stats)).catch(() => {});
      await AsyncStorage.removeItem(PROFILE_CACHE_KEY(user.uid)).catch(() => {});
      setRatingsCount(0);
      setWatchlistCount(0);
      setCleared(true);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setConfirmVisible(false);
      load();
    } finally {
      setClearing(false);
    }
  };

  const nothingToClear = ratingsCount === 0 && watchlistCount === 0;

  return (
    <View className="flex-1 pt-2" style={{ backgroundColor: colors.bg }}>
      <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.captionBold, letterSpacing: 0.5, paddingHorizontal: 16, paddingBottom: 8, paddingTop: 12 }}>
        YOUR LIBRARY
      </Text>

      <View className="flex-row gap-3 px-4">
        <View className="flex-1 items-center rounded-2xl border py-5 gap-1" style={[{ backgroundColor: colors.surface, borderColor: colors.border }, shadow(colors, 'subtle')]}>
          {loading ? (
            <ActivityIndicator color={colors.primary} />
          ) : (
            <Text style={{ ...TYPOGRAPHY.headingXL, color: colors.primary }}>{ratingsCount}</Text>
          )}
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>titles rated</Text>
        </View>
        <View className="flex-1 items-center rounded-2xl border py-5 gap-1" style={[{ backgroundColor: colors.surface, borderColor: colors.border }, shadow(colors, 'subtle')]}>
          {loading ? (
            <ActivityIndicator color={colors.primary} />
          ) : (
            <Text style={{ ...TYPOGRAPHY.headingXL, color: colors.primary }}>{watchlistCount}</Text>
          )}
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>on watchlist</Text>
        </View>
      </View>

      {cleared && (
        <View
          className="flex-row items-center gap-2 mx-4 mt-4 p-2.5 rounded-xl border"
          style={{ backgroundColor: `${colors.success}1F`, borderColor: `${colors.success}4D` }}
        >
          <CheckCircle2 size={16} color={colors.success} />
          <Text style={{ color: colors.success, ...TYPOGRAPHY.captionBold }}>Your library has been cleared.</Text>
        </View>
      )}

      <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.captionBold, letterSpacing: 0.5, paddingHorizontal: 16, paddingBottom: 8, paddingTop: 16 }}>
        DANGER ZONE
      </Text>
      <TouchableOpacity
        className="flex-row items-center gap-2.5 px-4 py-3.5 border-t border-b"
        style={{ borderColor: colors.border, opacity: (nothingToClear || clearing) ? 0.5 : 1 }}
        activeOpacity={0.7}
        disabled={nothingToClear || clearing || loading}
        onPress={() => { Haptics.selectionAsync(); setConfirmVisible(true); }}
      >
        <View
          className="w-8 h-8 rounded-xl items-center justify-center border"
          style={{ borderColor: `${colors.lost}59`, backgroundColor: `${colors.lost}1A` }}
        >
          {clearing ? (
            <ActivityIndicator size="small" color={colors.lost} />
          ) : (
            <Trash2 size={18} color={colors.lost} />
          )}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.lost }}>
            {clearing ? 'Clearing your library…' : 'Clear all'}
          </Text>
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>
            Permanently deletes every rating and watchlist entry
          </Text>
        </View>
      </TouchableOpacity>

      <Modal visible={confirmVisible} transparent animationType="fade" onRequestClose={() => setConfirmVisible(false)}>
        <View className="flex-1 items-center justify-center p-5" style={{ backgroundColor: 'rgba(0,0,0,0.6)' }}>
          <View className="w-full rounded-2xl border p-5 items-center" style={{ backgroundColor: colors.surface, borderColor: colors.border }}>
            <View
              className="w-12 h-12 rounded-full items-center justify-center mb-2"
              style={{ backgroundColor: `${colors.lost}1F` }}
            >
              <AlertTriangle size={24} color={colors.lost} />
            </View>
            <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text, textAlign: 'center', marginBottom: 4 }}>
              Clear your whole library?
            </Text>
            <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, textAlign: 'center', marginBottom: 20 }}>
              This permanently deletes {ratingsCount} rating{ratingsCount === 1 ? '' : 's'} and{' '}
              {watchlistCount} watchlist item{watchlistCount === 1 ? '' : 's'} from your account.
              This can't be undone.
            </Text>
            <View className="flex-row gap-3 w-full">
              <TouchableOpacity
                className="flex-1 items-center py-3 rounded-xl border"
                style={{ borderColor: colors.border }}
                activeOpacity={0.7}
                onPress={() => setConfirmVisible(false)}
              >
                <Text style={{ color: colors.text, ...TYPOGRAPHY.bodyBold }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                className="flex-1 items-center py-3 rounded-xl"
                style={{ backgroundColor: colors.lost }}
                activeOpacity={0.8}
                onPress={handleClearAll}
              >
                <Text style={{ color: '#fff', ...TYPOGRAPHY.bodyBold }}>Clear all</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
