import React, { useState } from 'react';
import { View, Text, Pressable, Switch, Alert } from 'react-native';
import { PartyPopper } from 'lucide-react-native';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import DeveloperSettingsScreen from './DeveloperSettingsScreen';
import FirestoreUsageScreen from './FirestoreUsageScreen';
import BadgeThresholdsScreen from './BadgeThresholdsScreen';
import DuelVoteTestTab from './DuelVoteTestTab';
import { useFrostlight, setFrostlight } from '../components/Frostlight';

const TABS = [
  { key: 'updates', label: 'App Updates' },
  { key: 'firestore', label: 'Firestore' },
  { key: 'wrapped', label: 'Wrapped' },
  { key: 'badges', label: 'Badges' },
  { key: 'duels', label: 'Duels' },
  { key: 'theme', label: 'Theme' },
];

// Wrapped has no scheduled server-side generation to check, like the
// rest of this app's derived data (badges, rarity stats), it's computed
// live every time it's viewed. So "does the monthly/yearly wrap work"
// isn't a question of whether some job ran; it's just calling
// computeWrapped with an explicit period and confirming it renders sane
// output. These two buttons do exactly that, bypassing WrappedScreen's
// default "current period" behavior.
function WrappedPreviewTab({ navigation, colors }) {
  const openPreview = (period) => {
    navigation.navigate('Wrapped', { period, refDate: new Date().toISOString() });
  };

  return (
    <View style={{ padding: 20, gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
        <PartyPopper size={18} color={colors.primary} />
        <Text style={{ fontFamily: 'Fredoka-SemiBold', fontSize: 16, color: colors.text }}>Preview Wrapped</Text>
      </View>
      <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, lineHeight: 18, marginBottom: 8 }}>
        Wrapped is computed live from your own ratings, not generated on a
        schedule, these open it directly with today's date, for whichever
        period, so you can confirm the computation itself is correct
        without waiting for a real month/year boundary.
      </Text>

      <Pressable
        onPress={() => openPreview('month')}
        style={{ backgroundColor: colors.primary, borderRadius: 14, paddingVertical: 13, alignItems: 'center' }}
      >
        <Text style={{ color: '#fff', ...TYPOGRAPHY.bodySmallBold }}>Preview This Month's Wrap</Text>
      </Pressable>
      <Pressable
        onPress={() => openPreview('year')}
        style={{ backgroundColor: colors.surface, borderColor: colors.surface, borderWidth: 1, borderRadius: 14, paddingVertical: 13, alignItems: 'center' }}
      >
        <Text style={{ color: colors.text, ...TYPOGRAPHY.bodySmallBold }}>Preview This Year's Wrap</Text>
      </Pressable>
    </View>
  );
}

function ThemeTab({ colors }) {
  const on = useFrostlight();
  const toggle = (next) => setFrostlight(next).catch((e) => Alert.alert("Couldn't change the theme", e.message));
  return (
    <View style={{ padding: 20, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: 'Fredoka-SemiBold', fontSize: 16, color: colors.text }}>Buttercup's Frostlight</Text>
        <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>Christmas theme for every user</Text>
      </View>
      <Switch value={on} onValueChange={toggle} trackColor={{ true: colors.primary }} />
    </View>
  );
}

export default function DeveloperToolsScreen({ navigation }) {
  const colors = useThemeColors();
  const [tab, setTab] = useState('updates');

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View
        style={{
          flexDirection: 'row', marginHorizontal: 16, marginTop: 12, marginBottom: 4,
          padding: 4, borderRadius: 14, borderWidth: 1,
          backgroundColor: colors.surface, borderColor: colors.surface,
        }}
      >
        {TABS.map((t) => {
          const active = tab === t.key;
          return (
            <Pressable
              key={t.key}
              onPress={() => setTab(t.key)}
              style={{
                flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 10,
                backgroundColor: active ? colors.primary : 'transparent',
              }}
            >
              <Text style={{ ...TYPOGRAPHY.captionBold, color: active ? '#fff' : colors.textSecondary }}>
                {t.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {tab === 'updates' && <DeveloperSettingsScreen />}
      {tab === 'firestore' && <FirestoreUsageScreen />}
      {tab === 'wrapped' && <WrappedPreviewTab navigation={navigation} colors={colors} />}
      {tab === 'badges' && <BadgeThresholdsScreen />}
      {tab === 'duels' && <DuelVoteTestTab />}
      {tab === 'theme' && <ThemeTab colors={colors} />}
    </View>
  );
}
