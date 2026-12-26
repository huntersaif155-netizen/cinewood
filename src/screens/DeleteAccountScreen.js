import React, { useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, ScrollView, Alert, ActivityIndicator,
} from 'react-native';
import {
  AlertTriangle, Trash2, Lock, ShieldCheck, Star, Film,
  Users2, MessageCircle, Bell, UserRound,
} from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import {
  EmailAuthProvider, reauthenticateWithCredential, deleteUser, signOut,
} from 'firebase/auth';
import { auth } from '../services/firebase';
import { deleteAllUserData } from '../services/db';
import { markAccountJustDeleted } from '../services/accountDeletionFlag';
import { forgetAccount } from '../services/accountSwitcher';
import { useGoogleSignIn } from '../services/googleAuth';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import KeyboardScreen from '../components/KeyboardScreen';

const WILL_BE_DELETED = [
  { Icon: Star, label: 'All your ratings & reviews' },
  { Icon: Film, label: 'Your watchlist' },
  { Icon: Users2, label: 'Friends & pending requests' },
  { Icon: MessageCircle, label: 'Your chats & messages' },
  { Icon: Bell, label: 'Notifications' },
  { Icon: UserRound, label: 'Your profile & photo' },
];

const CONFIRM_WORD = 'DELETE';

export default function DeleteAccountScreen({ navigation }) {
  const colors = useThemeColors();
  const user = auth.currentUser;
  const isGoogleUser = user?.providerData?.some((p) => p.providerId === 'google.com');

  const [confirmText, setConfirmText] = useState('');
  const [password, setPassword] = useState('');
  const [stage, setStage] = useState('form'); // 'form' | 'deleting'
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState('');
  const [googleVerified, setGoogleVerified] = useState(false);

  const { promptAsync: googlePromptAsync } = useGoogleSignIn((err) => {
    setError(err.code ? 'Google verification failed. Please try again.' : err.message);
  });

  const canSubmit =
    confirmText.trim().toUpperCase() === CONFIRM_WORD &&
    (isGoogleUser ? googleVerified : password.length > 0);

  const handleVerifyGoogle = async () => {
    Haptics.selectionAsync();
    setError('');
    const originalUid = user?.uid;
    const result = await googlePromptAsync();
    if (result.type !== 'success') {
      if (result.type === 'error') setError('Google verification failed. Please try again.');
      return;
    }
    // useGoogleSignIn's own effect (reacting to the auth-session response)
    // is what actually calls signInWithCredential — it lands a render
    // cycle after promptAsync() resolves here, so give it a moment.
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r, 300));
      if (auth.currentUser?.uid === originalUid) {
        setGoogleVerified(true);
        return;
      }
    }
    setError('Could not verify with Google. Please try again.');
  };

  const reauthenticate = async () => {
    if (isGoogleUser) {
      if (!googleVerified) throw new Error('Please verify with Google first.');
      return;
    }
    const credential = EmailAuthProvider.credential(user.email, password);
    await reauthenticateWithCredential(user, credential);
  };

  const runDeletion = async () => {
    setStage('deleting');
    setError('');
    const uid = user.uid;
    try {
      setProgressLabel('Verifying your identity…');
      await reauthenticate();

      await deleteAllUserData(uid, setProgressLabel);

      setProgressLabel('Finishing up…');
      forgetAccount(uid).catch(() => {});

      // Tell RootNavigator to show the goodbye screen BEFORE the auth
      // state flips to null and this screen unmounts.
      markAccountJustDeleted();

      try {
        await deleteUser(auth.currentUser);
      } catch (e) {
        // Data is already gone either way — fall back to a plain sign-out
        // so the user isn't left in a half-deleted, still-logged-in state.
        await signOut(auth).catch(() => {});
      }
    } catch (err) {
      setStage('form');
      if (err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential') {
        setError('That password is incorrect.');
      } else if (err.code === 'auth/too-many-requests') {
        setError('Too many attempts — please wait a moment and try again.');
      } else {
        setError(err.message || 'Something went wrong. Please try again.');
      }
    }
  };

  const confirmAndDelete = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    Alert.alert(
      'Delete your account?',
      'This permanently removes your account and everything in it. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete forever', style: 'destructive', onPress: runDeletion },
      ]
    );
  };

  if (stage === 'deleting') {
    return (
      <View className="flex-1 items-center justify-center px-8" style={{ backgroundColor: colors.bg }}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.text, marginTop: 20, textAlign: 'center' }}>
          {progressLabel || 'Deleting your account…'}
        </Text>
        <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 6, textAlign: 'center' }}>
          Please don't close the app.
        </Text>
      </View>
    );
  }

  return (
    <KeyboardScreen style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <View
          className="items-center justify-center rounded-full mb-4"
          style={{ width: 64, height: 64, backgroundColor: `${colors.lost}1A`, alignSelf: 'center' }}
        >
          <AlertTriangle size={30} color={colors.lost} />
        </View>
        <Text style={{ ...TYPOGRAPHY.heading, color: colors.text, textAlign: 'center' }}>
          Delete your account
        </Text>
        <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.textSecondary, textAlign: 'center', marginTop: 6, marginBottom: 20 }}>
          This is permanent. Here's everything that will be removed:
        </Text>

        <View className="rounded-2xl border p-4" style={{ backgroundColor: colors.surface, borderColor: colors.border }}>
          {WILL_BE_DELETED.map(({ Icon, label }, i) => (
            <View key={label} className="flex-row items-center gap-3" style={{ marginTop: i === 0 ? 0 : 12 }}>
              <View className="items-center justify-center rounded-xl" style={{ width: 32, height: 32, backgroundColor: `${colors.lost}14` }}>
                <Icon size={16} color={colors.lost} />
              </View>
              <Text style={{ ...TYPOGRAPHY.bodySmallBold, color: colors.text }}>{label}</Text>
            </View>
          ))}
        </View>

        <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 16 }}>
          To confirm, type {CONFIRM_WORD} below.
        </Text>
        <TextInput
          className="mt-2 rounded-xl border px-4 py-3"
          style={{ backgroundColor: colors.surface, borderColor: colors.border, color: colors.text, fontFamily: 'Nunito-Bold', letterSpacing: 1 }}
          value={confirmText}
          onChangeText={setConfirmText}
          placeholder={CONFIRM_WORD}
          placeholderTextColor={colors.textSecondary}
          autoCapitalize="characters"
          autoCorrect={false}
        />

        {isGoogleUser ? (
          <TouchableOpacity
            className="flex-row items-center justify-center gap-2 mt-4 rounded-xl border py-3.5"
            style={{
              borderColor: googleVerified ? colors.success : colors.border,
              backgroundColor: googleVerified ? `${colors.success}14` : colors.surface,
            }}
            onPress={handleVerifyGoogle}
            activeOpacity={0.85}
          >
            <ShieldCheck size={17} color={googleVerified ? colors.success : colors.text} />
            <Text style={{ ...TYPOGRAPHY.bodySmallBold, color: googleVerified ? colors.success : colors.text }}>
              {googleVerified ? 'Verified with Google' : 'Verify with Google'}
            </Text>
          </TouchableOpacity>
        ) : (
          <>
            <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 16 }}>
              Enter your password to verify it's you.
            </Text>
            <View
              className="flex-row items-center gap-2 mt-2 rounded-xl border px-4"
              style={{ backgroundColor: colors.surface, borderColor: colors.border }}
            >
              <Lock size={16} color={colors.textSecondary} />
              <TextInput
                className="flex-1 py-3"
                style={{ color: colors.text, fontFamily: 'Nunito' }}
                value={password}
                onChangeText={setPassword}
                placeholder="Current password"
                placeholderTextColor={colors.textSecondary}
                secureTextEntry
              />
            </View>
          </>
        )}

        {!!error && (
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.lost, marginTop: 12 }}>{error}</Text>
        )}

        <TouchableOpacity
          className="flex-row items-center justify-center gap-2 rounded-2xl mt-8 py-4"
          style={{ backgroundColor: canSubmit ? colors.lost : colors.border }}
          disabled={!canSubmit}
          onPress={confirmAndDelete}
          activeOpacity={0.85}
        >
          <Trash2 size={18} color="#fff" />
          <Text style={{ ...TYPOGRAPHY.bodyBold, color: '#fff' }}>Delete my account</Text>
        </TouchableOpacity>

        <TouchableOpacity className="items-center mt-4 py-2" onPress={() => navigation.goBack()}>
          <Text style={{ ...TYPOGRAPHY.bodySmallBold, color: colors.textSecondary }}>Cancel</Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardScreen>
  );
}
