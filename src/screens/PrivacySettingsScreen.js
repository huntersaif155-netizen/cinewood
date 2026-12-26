import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Lock } from 'lucide-react-native';
import { auth } from '../services/firebase';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { PRIVACY_FIELDS, PRIVACY_OPTIONS, getPrivacySettings, updatePrivacySettings } from '../services/privacy';

function FieldRow({ field, value, onChange, colors }) {
  return (
    <View style={{ marginBottom: 22 }}>
      <Text style={{ ...TYPOGRAPHY.bodySmallBold, color: colors.text }}>{field.label}</Text>
      {field.hint && (
        <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 2 }}>{field.hint}</Text>
      )}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
        {PRIVACY_OPTIONS.map((opt) => {
          const selected = value === opt.key;
          return (
            <TouchableOpacity
              key={opt.key}
              onPress={() => onChange(field.key, opt.key)}
              style={{
                flex: 1,
                paddingVertical: 10,
                borderRadius: 12,
                alignItems: 'center',
                borderWidth: 1.5,
                backgroundColor: selected ? colors.primary : colors.surface,
                borderColor: selected ? colors.primary : colors.border,
              }}
            >
              <Text style={{
                ...TYPOGRAPHY.captionBold,
                color: selected ? '#FFFFFF' : colors.textSecondary,
              }}>
                {opt.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

export default function PrivacySettingsScreen() {
  const colors = useThemeColors();
  const user = auth.currentUser;
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [savingField, setSavingField] = useState(null);

  useEffect(() => {
    if (!user) return;
    getPrivacySettings(user.uid).then(setSettings).finally(() => setLoading(false));
  }, [user]);

  const handleChange = async (field, value) => {
    Haptics.selectionAsync();
    const previous = settings;
    setSettings((s) => ({ ...s, [field]: value })); // optimistic
    setSavingField(field);
    try {
      await updatePrivacySettings(user.uid, { [field]: value });
    } catch (err) {
      setSettings(previous); // revert on failure
    } finally {
      setSavingField(null);
    }
  };

  if (loading || !settings) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <Lock size={16} color={colors.textSecondary} />
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, flex: 1 }}>
            Choose who can see each part of your profile. Changes save immediately.
          </Text>
        </View>

        <View style={{ marginTop: 20 }}>
          {PRIVACY_FIELDS.map((field) => (
            <FieldRow
              key={field.key}
              field={field}
              value={settings[field.key]}
              onChange={handleChange}
              colors={colors}
            />
          ))}
        </View>
      </ScrollView>
    </View>
  );
}
