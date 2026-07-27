import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
} from 'react-native';
import { colors, spacing, radius, typography } from '../theme/theme';
import { getRecentActivity } from '../services/db';

function timeAgo(ts) {
  if (!ts?.toDate) return '';
  const diffMs = Date.now() - ts.toDate().getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function activityLabel(item) {
  if (item.type === 'added_content') return `added "${item.contentName}"`;
  if (item.type === 'rated') return `rated "${item.contentName}" ${item.extra?.stars ?? ''}/10`;
  return `commented on "${item.contentName}"`;
}

export default function NotificationsScreen({ navigation }) {
  const [activity, setActivity] = useState([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const a = await getRecentActivity();
    setActivity(a);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  return (
    <FlatList
      style={styles.container}
      contentContainerStyle={{ padding: spacing.lg, flexGrow: 1 }}
      data={activity}
      keyExtractor={(item) => item.id}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accentBlue} />
      }
      renderItem={({ item }) => (
        <TouchableOpacity
          style={styles.row}
          onPress={() =>
            item.contentId &&
            navigation.navigate('ContentDetail', { contentId: item.contentId })
          }
        >
          <View style={styles.dot} />
          <View style={{ flex: 1 }}>
            <Text style={typography.body}>
              <Text style={{ fontWeight: '700' }}>{item.userName}</Text>{' '}
              {activityLabel(item)}
            </Text>
            <Text style={[typography.caption, { marginTop: 2 }]}>{timeAgo(item.createdAt)}</Text>
          </View>
        </TouchableOpacity>
      )}
      ListEmptyComponent={
        <Text style={[typography.caption, { textAlign: 'center', marginTop: spacing.xl }]}>
          No activity yet.
        </Text>
      }
    />
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: spacing.sm,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.accentBlue,
    marginTop: 6,
  },
});
