import React from 'react';
import { View, Text } from 'react-native';
import { MotiView, MotiText } from 'moti';
import { User, Mail, Lock, Check } from 'lucide-react-native';
import { TYPOGRAPHY } from '../theme/tokens';

// Shows the account "coming to life" as the person types — an avatar with
// their initial, their name and email updating live, and the password step
// flipping to a checkmark once it's valid (never revealing the password
// itself).
export default function AccountPreviewCard({ name, email, passwordValid, colors }) {
  const initial = name.trim().charAt(0).toUpperCase() || '?';

  return (
    <MotiView
      from={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: 'timing', duration: 400 }}
      className="rounded-3xl border p-5 mb-6"
      style={{ backgroundColor: colors.surface, borderColor: colors.border }}
    >
      <View className="flex-row items-center gap-4">
        <MotiView
          key={initial}
          from={{ scale: 0.7, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', damping: 12 }}
          className="items-center justify-center rounded-full"
          style={{ width: 56, height: 56, backgroundColor: `${colors.primary}22` }}
        >
          <Text style={{ ...TYPOGRAPHY.heading, color: colors.primary }}>{initial}</Text>
        </MotiView>

        <View className="flex-1">
          <MotiText
            key={name || 'empty-name'}
            from={{ opacity: 0, translateY: 4 }}
            animate={{ opacity: 1, translateY: 0 }}
            transition={{ type: 'timing', duration: 220 }}
            style={{ ...TYPOGRAPHY.headingXS, color: name ? colors.text : colors.textSecondary }}
            numberOfLines={1}
          >
            {name.trim() || 'Your name'}
          </MotiText>
          <MotiText
            key={email || 'empty-email'}
            from={{ opacity: 0, translateY: 4 }}
            animate={{ opacity: 1, translateY: 0 }}
            transition={{ type: 'timing', duration: 220 }}
            style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 2 }}
            numberOfLines={1}
          >
            {email.trim() || 'you@example.com'}
          </MotiText>
        </View>
      </View>

      <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 14 }} />

      <View className="flex-row items-center justify-between">
        <View className="flex-row items-center gap-2">
          <Lock size={14} color={colors.textSecondary} />
          <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.textSecondary }}>Password</Text>
        </View>
        <MotiView
          animate={{ scale: passwordValid ? [1, 1.15, 1] : 1 }}
          transition={{ type: 'timing', duration: 300 }}
          className="flex-row items-center gap-1.5 rounded-full px-2.5 py-1"
          style={{ backgroundColor: passwordValid ? `${colors.success}1A` : colors.bg }}
        >
          {passwordValid && <Check size={12} color={colors.success} strokeWidth={3} />}
          <Text
            style={{
              ...TYPOGRAPHY.captionBold,
              color: passwordValid ? colors.success : colors.textSecondary,
            }}
          >
            {passwordValid ? 'Set' : 'Not set'}
          </Text>
        </MotiView>
      </View>
    </MotiView>
  );
}
