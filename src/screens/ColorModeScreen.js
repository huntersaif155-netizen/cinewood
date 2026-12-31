import React from 'react';
import { View, Text, Pressable, Switch } from 'react-native';
import { useLiteMode, setLiteMode } from '../services/performance';
import * as Haptics from 'expo-haptics';
import { Sun, Moon, Smartphone, Check } from 'lucide-react-native';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { useTheme } from '../theme/ThemeContext';

const THEME_OPTIONS = [
  { key: 'system', label: 'Auto', desc: 'Follows your device setting', Icon: Smartphone },
  { key: 'light', label: 'Light', desc: 'Always use the light palette', Icon: Sun },
  { key: 'dark', label: 'Dark', desc: 'Always use the dark palette', Icon: Moon },
];

export default function ColorModeScreen() {
  const colors = useThemeColors();
  const lite = useLiteMode();
  const { mode, setMode } = useTheme();

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: 16 }}>
      <Text
        style={{
          ...TYPOGRAPHY.caption, color: colors.textSecondary,
          paddingHorizontal: 20, marginBottom: 12,
        }}
      >
        Choose how Cinewood looks. Auto switches with your device's system setting.
      </Text>

      {THEME_OPTIONS.map((opt) => {
        const selected = mode === opt.key;
        return (
          <Pressable
            key={opt.key}
            onPress={() => { Haptics.selectionAsync(); setMode(opt.key); }}
            style={{
              flexDirection: 'row', alignItems: 'center', gap: 14,
              marginHorizontal: 16, marginVertical: 6,
              paddingHorizontal: 16, paddingVertical: 14,
              borderRadius: 16, borderWidth: 1,
              backgroundColor: colors.surface,
              borderColor: selected ? colors.primary : colors.border,
            }}
          >
            <View
              style={{
                width: 40, height: 40, borderRadius: 13,
                alignItems: 'center', justifyContent: 'center',
                backgroundColor: selected ? colors.primary : `${colors.primary}1A`,
              }}
            >
              <opt.Icon size={19} color={selected ? '#fff' : colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.text }}>{opt.label}</Text>
              <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 1 }}>
                {opt.desc}
              </Text>
            </View>
            {selected && <Check size={20} color={colors.primary} />}
          </Pressable>
        );
      })}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 16 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.text }}>Performance mode</Text>
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>Fewer effects, smoother on slower phones</Text>
        </View>
        <Switch value={lite} onValueChange={setLiteMode} trackColor={{ true: colors.primary }} />
      </View>
    </View>
  );
}
