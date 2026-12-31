import React, { useCallback, useState, useEffect } from 'react';
import { View, Text, ScrollView, Linking, Pressable, Alert } from 'react-native';
import { Image } from 'expo-image';
import {
  UserCog, ArrowLeftRight, Library, MessageCircle, CloudDownload,
  Palette, Sparkles, Wrench, ShieldCheck, ChevronRight, LogOut, UserX, Globe,
} from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { MotiView } from 'moti';
import { useFocusEffect } from '@react-navigation/native';
import { signOut } from 'firebase/auth';
import { auth } from '../services/firebase';
import { getUserProfile } from '../services/db';
import { isDeveloperEmail } from '../services/usageLogger';
import { useThemeColors, PALETTES } from '../theme/palette';
import { TYPOGRAPHY, RADIUS } from '../theme/tokens';
import { useTheme } from '../theme/ThemeContext';
import Constants from 'expo-constants';
import { PRIVACY_POLICY_URL, TERMS_OF_SERVICE_URL } from '../config/legal';
import Section from '../components/ui/Section';
import ListRow from '../components/ui/ListRow';
import WatchRegionModal from '../components/WatchRegionModal';
import { getWatchRegion, setWatchRegion, WATCH_REGIONS } from '../services/watchRegion';

const THEME_LABELS = { system: 'Auto', light: 'Light', dark: 'Dark' };

// Import & Export intentionally remains in this section, unchanged.
const SECTIONS = [
  {
    title: 'Account',
    rows: [
      { key: 'accountSettings', Icon: UserCog, label: 'Account Settings', screen: 'AccountSettings' },
    ],
  },
  {
    title: 'Appearance',
    rows: [
      { key: 'colorMode', Icon: Palette, label: 'Color Mode', screen: 'ColorMode' },
      { key: 'theme', Icon: Sparkles, label: 'Theme', screen: 'Theme' },
    ],
  },
  {
    title: 'Library & data',
    rows: [
      { key: 'importExport', Icon: ArrowLeftRight, label: 'Import & Export', screen: 'ImportExport' },
      { key: 'cinewoodLibrary', Icon: Library, label: 'Cinewood Library', screen: 'CinewoodLibrary' },
      // Was previously unreachable: WatchRegionModal and getWatchRegion/
      // setWatchRegion in services/watchRegion.js were fully built but
      // had no entry point anywhere, the region used for "where to
      // watch" on a title's page (ContentDetailScreen) was permanently
      // stuck at the US default. This is that entry point.
      { key: 'watchRegion', Icon: Globe, label: 'Watch Region', modal: 'watchRegion' },
    ],
  },
  {
    title: 'Support & legal',
    rows: [
      { key: 'feedback', Icon: MessageCircle, label: 'Feedback & support', screen: 'Feedback' },
      { key: 'appUpdates', Icon: CloudDownload, label: "What's New", screen: 'AppUpdates' },
      { key: 'privacyPolicy', Icon: ShieldCheck, label: 'Privacy Policy', externalUrl: PRIVACY_POLICY_URL },
      { key: 'terms', Icon: ShieldCheck, label: 'Terms of Service', externalUrl: TERMS_OF_SERVICE_URL },
    ],
  },
];

const DEV_SECTION = {
  title: 'Developer',
  rows: [
    { key: 'developerTools', Icon: Wrench, label: "Developer's Tools", screen: 'DeveloperTools' },
  ],
};

const DANGER_SECTION = {
  title: 'Danger zone',
  rows: [
    { key: 'signOut', Icon: LogOut, label: 'Sign out', action: 'signOut', danger: true },
    { key: 'switchAccount', Icon: ArrowLeftRight, label: 'Switch account', screen: 'SwitchAccount', danger: true },
    { key: 'deleteAccount', Icon: UserX, label: 'Delete account', screen: 'DeleteAccount', danger: true },
  ],
};

const APP_VERSION = Constants.expoConfig?.version || Constants.manifest?.version || '1.0.0';

function AccountHeader({ navigation, colors, user, username }) {
  const displayName = user?.displayName || 'Cinewood member';
  const fallbackLetter = (user?.displayName || user?.email || '?')[0].toUpperCase();

  return (
    <MotiView
      from={{ opacity: 0, translateY: -10 }}
      animate={{ opacity: 1, translateY: 0 }}
      transition={{ type: 'timing', duration: 260 }}
      style={{ marginHorizontal: 20 }}
    >
      <Pressable
        onPress={() => {
          Haptics.selectionAsync();
          navigation.navigate('ProfileHome');
        }}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          padding: 16,
          borderRadius: RADIUS.card,
          backgroundColor: colors.surface,
        }}
      >
        {user?.photoURL ? (
          <Image
            source={{ uri: user.photoURL }}
            style={{ width: 58, height: 58, borderRadius: 29, borderWidth: 2, borderColor: colors.primary }}
          />
        ) : (
          <View
            style={{
              width: 58,
              height: 58,
              borderRadius: 29,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: colors.primary,
            }}
          >
            <Text style={{ color: '#fff', fontFamily: 'Fredoka-SemiBold', fontSize: 25 }}>
              {fallbackLetter}
            </Text>
          </View>
        )}

        <View style={{ flex: 1, marginLeft: 14 }}>
          <Text style={{ ...TYPOGRAPHY.title, color: colors.text }} numberOfLines={1}>
            {displayName}
          </Text>
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 2 }} numberOfLines={1}>
            {username ? `@${username}` : user?.email || 'Complete your profile'}
          </Text>
          <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.primary, marginTop: 5 }}>
            View profile
          </Text>
        </View>

        <ChevronRight size={19} color={colors.textSecondary} />
      </Pressable>
    </MotiView>
  );
}

function AppInfoCard({ colors }) {
  return (
    <MotiView
      from={{ opacity: 0, translateY: 8 }}
      animate={{ opacity: 1, translateY: 0 }}
      transition={{ type: 'timing', duration: 280, delay: 180 }}
      style={{
        marginHorizontal: 16,
        marginTop: 18,
        paddingTop: 18,
        borderTopWidth: 1,
        borderTopColor: colors.border,
        alignItems: 'center',
      }}
    >
      <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text }}>Cinewood</Text>
      <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 3 }}>
        Your movie life, organized.
      </Text>
      <Text style={{ ...TYPOGRAPHY.micro, color: colors.textSecondary, marginTop: 10 }}>
        Version {APP_VERSION}
      </Text>
    </MotiView>
  );
}

export default function SettingsScreen({ navigation }) {
  const colors = useThemeColors();
  const { mode, paletteId } = useTheme();
  const [user, setUser] = useState(auth.currentUser);
  const [username, setUsername] = useState('');
  const [regionCode, setRegionCode] = useState('US');
  const [regionModalVisible, setRegionModalVisible] = useState(false);
  const isDeveloper = isDeveloperEmail(auth.currentUser?.email);
  const sections = isDeveloper
    ? [...SECTIONS, DEV_SECTION, DANGER_SECTION]
    : [...SECTIONS, DANGER_SECTION];

  useEffect(() => {
    getWatchRegion().then(setRegionCode).catch(() => {});
  }, []);

  useFocusEffect(
    useCallback(() => {
      const currentUser = auth.currentUser;
      setUser(currentUser ? { ...currentUser } : null);
      if (!currentUser) return undefined;

      let cancelled = false;
      getUserProfile(currentUser.uid)
        .then((profile) => {
          if (!cancelled) setUsername(profile?.username || '');
        })
        .catch(() => {
          if (!cancelled) setUsername('');
        });

      return () => { cancelled = true; };
    }, [])
  );

  const handleRowPress = (row) => {
    Haptics.selectionAsync();

    if (row.action === 'signOut') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      Alert.alert('Sign out?', 'You can always sign back in.', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign out',
          style: 'destructive',
          onPress: () => signOut(auth),
        },
      ]);
      return;
    }

    if (row.externalUrl) {
      Linking.openURL(row.externalUrl);
      return;
    }

    if (row.modal === 'watchRegion') {
      setRegionModalVisible(true);
      return;
    }

    if (row.screen) navigation.navigate(row.screen);
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: 12, paddingBottom: 40 }}
      showsVerticalScrollIndicator={false}
    >
      <AccountHeader
        navigation={navigation}
        colors={colors}
        user={user}
        username={username}
      />

      {sections.map((section) => (
        <Section key={section.title} title={section.title} grouped style={{ marginTop: 24 }}>
          {section.rows.map((row, i) => (
            <ListRow
              key={row.key}
              Icon={row.Icon}
              label={row.label}
              danger={row.danger}
              last={i === section.rows.length - 1}
              value={
                row.key === 'colorMode'
                  ? THEME_LABELS[mode]
                  : row.key === 'theme'
                    ? PALETTES[paletteId]?.label
                    : row.key === 'watchRegion'
                      ? WATCH_REGIONS.find((r) => r.code === regionCode)?.label || regionCode
                      : undefined
              }
              onPress={() => { Haptics.selectionAsync(); handleRowPress(row); }}
            />
          ))}
        </Section>
      ))}

      <AppInfoCard colors={colors} />

      <WatchRegionModal
        visible={regionModalVisible}
        currentRegion={regionCode}
        onSelect={(code) => {
          setRegionCode(code);
          setWatchRegion(code).catch(() => {});
          setRegionModalVisible(false);
        }}
        onClose={() => setRegionModalVisible(false)}
      />
    </ScrollView>
  );
}