import React, { useEffect, useState } from 'react';
import { View, Text, Modal, TextInput, TouchableOpacity, ActivityIndicator, KeyboardAvoidingView, Platform } from 'react-native';
import { AtSign, Check, X as XIcon } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { isUsernameAvailable, setUsername, validateUsernameFormat } from '../services/db';

// Forced once on accounts created before usernames existed. No skip/close
// button on purpose — usernames are how people get added as friends now,
// so an account without one is basically unreachable. Shown as a plain
// Modal rendered over MainTabs (see RootNavigator), not a screen, so it
// can't be navigated away from.
export default function UsernamePromptModal({ visible, userId, onDone }) {
  const colors = useThemeColors();
  const [value, setValue] = useState('');
  const [checking, setChecking] = useState(false);
  const [available, setAvailable] = useState(null); // null = unknown yet
  const [formatError, setFormatError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);

  useEffect(() => {
    if (!value) {
      setAvailable(null);
      setFormatError(null);
      return;
    }
    const err = validateUsernameFormat(value);
    setFormatError(err);
    if (err) {
      setAvailable(null);
      return;
    }
    setChecking(true);
    const t = setTimeout(async () => {
      try {
        const ok = await isUsernameAvailable(value, userId);
        setAvailable(ok);
      } catch {
        setAvailable(null);
      } finally {
        setChecking(false);
      }
    }, 400);
    return () => clearTimeout(t);
  }, [value, userId]);

  const canSubmit = !formatError && available === true && !saving;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    Haptics.selectionAsync();
    setSaving(true);
    setSaveError(null);
    try {
      await setUsername(userId, value);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onDone();
    } catch (err) {
      setSaveError(err.message || 'Something went wrong.');
      setAvailable(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade">
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'center', paddingHorizontal: 24 }}
      >
        <View style={{ backgroundColor: colors.bg, borderRadius: 24, padding: 24, borderWidth: 1, borderColor: colors.border }}>
          <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text }}>Pick a username</Text>
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 6, lineHeight: 19 }}>
            Friends will use this to find and add you. Your display name is still what people see everywhere else.
          </Text>

          <View
            style={{
              flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 20,
              borderWidth: 1.5, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12,
              borderColor: formatError || available === false ? colors.lost : (available === true ? colors.success : colors.border),
              backgroundColor: colors.surface,
            }}
          >
            <AtSign size={17} color={colors.textSecondary} />
            <TextInput
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              value={value}
              onChangeText={(t) => setValue(t.replace(/\s/g, ''))}
              placeholder="username"
              placeholderTextColor={colors.textSecondary}
              style={{ flex: 1, color: colors.text, ...TYPOGRAPHY.body }}
            />
            {checking && <ActivityIndicator size="small" color={colors.primary} />}
            {!checking && available === true && <Check size={18} color={colors.success} />}
            {!checking && available === false && <XIcon size={18} color={colors.lost} />}
          </View>

          <Text style={{ ...TYPOGRAPHY.caption, marginTop: 8, color: formatError ? colors.lost : (available === false ? colors.lost : colors.textSecondary) }}>
            {formatError
              ? formatError
              : available === false
                ? (saveError || 'That username is taken.')
                : 'Lowercase letters, numbers, and underscores only.'}
          </Text>

          <TouchableOpacity
            disabled={!canSubmit}
            onPress={handleSubmit}
            style={{
              marginTop: 20, borderRadius: 14, paddingVertical: 14, alignItems: 'center',
              backgroundColor: canSubmit ? colors.primary : colors.border,
            }}
          >
            {saving ? <ActivityIndicator color="#FFFFFF" /> : (
              <Text style={{ color: '#FFFFFF', ...TYPOGRAPHY.bodyBold }}>Save Username</Text>
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
