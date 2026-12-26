import React, { useCallback, useState } from 'react';
import { View, ScrollView, Alert } from 'react-native';
import { User, Users, Lock, LogOut, UserX, MailCheck } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useFocusEffect } from '@react-navigation/native';
import { signOut, sendEmailVerification } from 'firebase/auth';
import { auth } from '../services/firebase';
import { useThemeColors } from '../theme/palette';
import SettingsRow from '../components/SettingsRow';

const ROWS = [
  { key: 'profile', Icon: User, label: 'Profile', screen: 'ProfileSettings' },
  { key: 'switchAccount', Icon: Users, label: 'Switch Account', screen: 'SwitchAccount' },
  { key: 'privacy', Icon: Lock, label: 'Privacy', screen: 'PrivacySettings' },
];

export default function AccountSettingsScreen({ navigation }) {
  const colors = useThemeColors();
  const [emailVerified, setEmailVerified] = useState(auth.currentUser?.emailVerified ?? true);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        try { await auth.currentUser?.reload(); } catch {}
        if (active) setEmailVerified(auth.currentUser?.emailVerified ?? true);
      })();
      return () => { active = false; };
    }, [])
  );

  const handleVerifyEmail = () => {
    Haptics.selectionAsync();
    Alert.alert(
      'Verify your email',
      'We\u2019ll send a verification link to your email. Tap it, then come back here.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Send link', onPress: () => sendEmailVerification(auth.currentUser).catch(() => {}) },
      ]
    );
  };

  const handleSignOut = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert('Sign out?', 'You can always sign back in.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => signOut(auth) },
    ]);
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: 8, paddingBottom: 40 }}
      showsVerticalScrollIndicator={false}
    >
      {ROWS.map((row, i) => (
        <SettingsRow
          key={row.key}
          Icon={row.Icon}
          label={row.label}
          index={i}
          onPress={() => { Haptics.selectionAsync(); navigation.navigate(row.screen); }}
        />
      ))}

      {!emailVerified && (
        <SettingsRow
          Icon={MailCheck}
          label="Verify Email"
          index={ROWS.length}
          onPress={handleVerifyEmail}
        />
      )}

      <View style={{ marginTop: 24 }}>
        <SettingsRow Icon={LogOut} label="Sign out" danger index={ROWS.length} onPress={handleSignOut} />
        <SettingsRow
          Icon={UserX}
          label="Delete Account"
          danger
          index={ROWS.length + 1}
          onPress={() => { Haptics.selectionAsync(); navigation.navigate('DeleteAccount'); }}
        />
      </View>
    </ScrollView>
  );
}
