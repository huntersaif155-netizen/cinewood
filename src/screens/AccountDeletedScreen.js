import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { MotiView } from 'moti';
import Buttercup from '../components/Buttercup';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';

export default function AccountDeletedScreen({ onContinue }) {
  const colors = useThemeColors();

  return (
    <View className="flex-1 items-center justify-center px-8" style={{ backgroundColor: colors.bg }}>
      <MotiView
        from={{ opacity: 0, translateY: 12 }}
        animate={{ opacity: 1, translateY: 0 }}
        transition={{ type: 'timing', duration: 450 }}
        style={{ alignItems: 'center' }}
      >
        <Buttercup pose="happy" size={110} />
        <Text style={{ fontFamily: 'Fredoka-SemiBold', fontSize: 22, color: colors.text, marginTop: 20, textAlign: 'center' }}>
          Your account has been deleted
        </Text>
        <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.textSecondary, marginTop: 8, textAlign: 'center', lineHeight: 20 }}>
          We're sorry to see you go. Everything you rated, watched, and shared has been permanently removed.
        </Text>
      </MotiView>

      <TouchableOpacity
        className="rounded-2xl mt-10 px-8 py-4"
        style={{ backgroundColor: colors.primary }}
        onPress={onContinue}
        activeOpacity={0.85}
      >
        <Text style={{ ...TYPOGRAPHY.bodyBold, color: '#fff' }}>Continue</Text>
      </TouchableOpacity>
    </View>
  );
}
