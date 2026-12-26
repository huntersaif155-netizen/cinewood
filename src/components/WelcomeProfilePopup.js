import React, { useEffect, useState } from 'react';
import { View, Text, Modal, TouchableOpacity } from 'react-native';
import { MotiView } from 'moti';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import Buttercup from './Buttercup';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { auth } from '../services/firebase';
import { JUST_SIGNED_UP_KEY } from '../services/profileCompletion';

// Shown exactly once, right after a brand-new account lands on Home —
// SignupScreen sets the AsyncStorage flag this checks for. "Maybe Later"
// just dismisses; the Profile screen's completion card picks up from there.
export default function WelcomeProfilePopup({ navigation }) {
  const colors = useThemeColors();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    AsyncStorage.getItem(JUST_SIGNED_UP_KEY(uid)).then((flag) => {
      if (flag === 'true') {
        setVisible(true);
        AsyncStorage.removeItem(JUST_SIGNED_UP_KEY(uid)).catch(() => {});
      }
    });
  }, []);

  const dismiss = () => setVisible(false);

  const completeNow = () => {
    Haptics.selectionAsync();
    dismiss();
    navigation.navigate('Profile', { screen: 'ProfileHome' });
  };

  const maybeLater = () => {
    Haptics.selectionAsync();
    dismiss();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={dismiss}>
      <View className="flex-1 items-center justify-center px-6" style={{ backgroundColor: 'rgba(0,0,0,0.55)' }}>
        <MotiView
          from={{ opacity: 0, scale: 0.9, translateY: 12 }}
          animate={{ opacity: 1, scale: 1, translateY: 0 }}
          transition={{ type: 'spring', damping: 14 }}
          className="w-full rounded-3xl border p-6 items-center"
          style={{ backgroundColor: colors.surface, borderColor: colors.border }}
        >
          <Buttercup pose="happy" size={90} />
          <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text, marginTop: 14, textAlign: 'center' }}>
            Welcome to Cinewood!
          </Text>
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 6, textAlign: 'center', lineHeight: 19 }}>
            Your account is ready. Add a profile picture and a short bio so your friends know it's you.
          </Text>

          <TouchableOpacity
            className="w-full rounded-2xl mt-6 py-3.5 items-center"
            style={{ backgroundColor: colors.primary }}
            onPress={completeNow}
            activeOpacity={0.85}
          >
            <Text style={{ ...TYPOGRAPHY.bodyBold, color: '#fff' }}>Complete Now</Text>
          </TouchableOpacity>
          <TouchableOpacity className="mt-3 py-2" onPress={maybeLater}>
            <Text style={{ ...TYPOGRAPHY.bodySmallBold, color: colors.textSecondary }}>Maybe Later</Text>
          </TouchableOpacity>
        </MotiView>
      </View>
    </Modal>
  );
}
