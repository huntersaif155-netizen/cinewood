import React, { useCallback, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, ActivityIndicator, Alert } from 'react-native';
import { Image } from 'expo-image';
import { ChevronRight, PlusCircle } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useFocusEffect } from '@react-navigation/native';
import { signOut } from 'firebase/auth';
import { auth } from '../services/firebase';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { getSavedAccounts, forgetAccount, switchToAccount } from '../services/accountSwitcher';
import { useGoogleSignIn } from '../services/googleAuth';

export default function SwitchAccountScreen({ navigation }) {
  const colors = useThemeColors();
  const [accounts, setAccounts] = useState([]);
  const [switchingUid, setSwitchingUid] = useState(null);

  useFocusEffect(
    useCallback(() => {
      getSavedAccounts().then(setAccounts);
    }, [])
  );

  const { promptAsync: googlePromptAsync } = useGoogleSignIn((err) => {
    setSwitchingUid(null);
    Alert.alert("Couldn't switch accounts", err.message || 'Please try again.');
  });

  const handleSwitch = async (account) => {
    if (account.uid === auth.currentUser?.uid) return;
    Haptics.selectionAsync();
    setSwitchingUid(account.uid);
    const result = await switchToAccount(account.uid);
    if (result.ok) {
      // onAuthStateChanged in RootNavigator handles the actual screen switch.
      return;
    }
    if (result.needsGoogle) {
      await googlePromptAsync();
      setSwitchingUid(null);
      return;
    }
    setSwitchingUid(null);
    setAccounts((prev) => prev.filter((a) => a.uid !== account.uid));
    Alert.alert('Sign-in expired', result.error || 'Please log in again.');
  };

  const handleForget = (account) => {
    Alert.alert('Remove this account?', `You can always add "${account.name}" back by logging in again.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove', style: 'destructive',
        onPress: async () => {
          await forgetAccount(account.uid);
          setAccounts((prev) => prev.filter((a) => a.uid !== account.uid));
        },
      },
    ]);
  };

  const handleAddAccount = () => {
    Alert.alert(
      'Add another account',
      "You'll be signed out of this one to add another — it stays saved above, so switching back is one tap.",
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Continue', onPress: () => signOut(auth) },
      ]
    );
  };

  return (
    <View className="flex-1" style={{ backgroundColor: colors.bg }}>
      <FlatList
        data={accounts}
        keyExtractor={(a) => a.uid}
        contentContainerStyle={{ padding: 16 }}
        ListHeaderComponent={
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginBottom: 16 }}>
            Switch instantly between accounts saved on this device.
          </Text>
        }
        renderItem={({ item }) => {
          const isCurrent = item.uid === auth.currentUser?.uid;
          const isSwitching = switchingUid === item.uid;
          return (
            <TouchableOpacity
              className="flex-row items-center gap-3 rounded-2xl border p-3.5 mb-2.5"
              style={{ backgroundColor: colors.surface, borderColor: isCurrent ? colors.primary : colors.border }}
              activeOpacity={isCurrent ? 1 : 0.7}
              onPress={() => handleSwitch(item)}
              onLongPress={() => !isCurrent && handleForget(item)}
            >
              {item.photoURL ? (
                <Image source={{ uri: item.photoURL }} style={{ width: 44, height: 44, borderRadius: 22 }} contentFit="cover" transition={150} cachePolicy="memory-disk" />
              ) : (
                <View
                  className="items-center justify-center"
                  style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primary }}
                >
                  <Text style={{ color: '#fff', ...TYPOGRAPHY.title }}>
                    {(item.name || '?')[0].toUpperCase()}
                  </Text>
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.text }}>{item.name}</Text>
                <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>{item.email}</Text>
              </View>
              {isSwitching ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : isCurrent ? (
                <View className="rounded-full px-2.5 py-1" style={{ backgroundColor: `${colors.primary}29` }}>
                  <Text style={{ color: colors.primary, ...TYPOGRAPHY.overline }}>Current</Text>
                </View>
              ) : (
                <ChevronRight size={18} color={colors.textSecondary} />
              )}
            </TouchableOpacity>
          );
        }}
        ListFooterComponent={
          <TouchableOpacity
            className="flex-row items-center justify-center gap-2 py-3.5 mt-2"
            onPress={handleAddAccount}
          >
            <PlusCircle size={20} color={colors.primary} />
            <Text style={{ color: colors.primary, fontFamily: 'Nunito-Bold' }}>Add another account</Text>
          </TouchableOpacity>
        }
      />
    </View>
  );
}
