import React, { useEffect, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, StyleSheet } from 'react-native';
import { signOut } from 'firebase/auth';
import { auth } from '../services/firebase';
import { getUserRatings } from '../services/db';
import { colors, spacing, radius, typography } from '../theme/theme';
import RatingBadge from '../components/RatingBadge';

export default function ProfileScreen({ navigation }) {
  const [myRatings, setMyRatings] = useState([]);
  const user = auth.currentUser;

  useEffect(() => {
    if (!user) return;
    getUserRatings(user.uid).then(setMyRatings);
  }, []);

  const goToPublicProfile = () => {
    navigation.navigate('Home', {
      screen: 'PublicProfile',
      params: { userId: user?.uid, userName: user?.displayName || 'You' },
    });
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>
            {(user?.displayName || user?.email || '?')[0].toUpperCase()}
          </Text>
        </View>
        <Text style={typography.h1}>{user?.displayName || 'You'}</Text>
        <Text style={[typography.caption, { marginTop: 2 }]}>{user?.email}</Text>

        <View style={styles.statsRow}>
          <View style={styles.stat}>
            <Text style={styles.statNum}>{myRatings.length}</Text>
            <Text style={typography.caption}>Rated</Text>
          </View>
        </View>

        <View style={styles.actionsRow}>
          <TouchableOpacity onPress={goToPublicProfile} style={styles.actionBtn}>
            <Text style={{ color: colors.accentBlue, fontWeight: '600' }}>View public profile</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => signOut(auth)} style={styles.actionBtn}>
            <Text style={{ color: colors.textSecondary }}>Sign out</Text>
          </TouchableOpacity>
        </View>
      </View>

      <Text style={[typography.h2, { paddingHorizontal: spacing.lg, marginBottom: spacing.sm }]}>
        Your ratings
      </Text>
      <FlatList
        data={myRatings}
        keyExtractor={(item) => item.content.id}
        contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.xl }}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.row}
            onPress={() =>
              navigation.navigate('Home', {
                screen: 'ContentDetail',
                params: { contentId: item.content.id },
              })
            }
          >
            <View style={{ flex: 1 }}>
              <Text style={[typography.body, { fontWeight: '600' }]} numberOfLines={1}>
                {item.content.name}
              </Text>
              {item.content.year ? <Text style={typography.caption}>{item.content.year}</Text> : null}
            </View>
            <RatingBadge rating={item.rating.stars} size="sm" />
          </TouchableOpacity>
        )}
        ListEmptyComponent={
          <Text style={[typography.caption, { paddingTop: spacing.sm }]}>
            You haven't rated anything yet.
          </Text>
        }
      />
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
    marginBottom: spacing.md,
  },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.accentBlueDim,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
    borderWidth: 2,
    borderColor: colors.borderGlow,
  },
  avatarText: { color: colors.textPrimary, fontSize: 30, fontWeight: '700' },
  statsRow: { flexDirection: 'row', gap: spacing.xl, marginTop: spacing.md },
  stat: { alignItems: 'center' },
  statNum: { fontSize: 22, fontWeight: '700', color: colors.accentBlue },
  actionsRow: { flexDirection: 'row', gap: spacing.lg, marginTop: spacing.md },
  actionBtn: { paddingVertical: spacing.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
});
