import React from 'react';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useThemeColors } from '../theme/palette';
import { SPACING } from '../theme/tokens';
import CinewoodLeaderboard from '../components/CinewoodLeaderboard';

export default function LeaderboardScreen({ navigation }) {
  const colors = useThemeColors();
  return (
    <SafeAreaView edges={['bottom']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ padding: SPACING.base, paddingBottom: SPACING.xxl }}>
        <CinewoodLeaderboard
          onSelectUser={(entry) => navigation.navigate('PublicProfile', { userId: entry.uid, userName: entry.name })}
        />
      </ScrollView>
    </SafeAreaView>
  );
}
