import React from 'react';
import { View, Text, Pressable } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Check } from 'lucide-react-native';
import { useThemeColors, PALETTES } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { useTheme } from '../theme/ThemeContext';

// Settings -> Theme. Each option is a full readymade pack (Goth, Aesthetic,
// Ocean, Noir, …) — not a raw color picker — so picking one instantly
// looks considered rather than like a random swatch combo. The three dots
// preview each pack's primary/secondary/tertiary so people can tell them
// apart at a glance before committing. Light/Dark mode (Settings ->
// Color Mode) is independent of this — whichever pack is picked here still
// switches with that setting.
export default function ThemeScreen() {
  const colors = useThemeColors();
  const { paletteId, setPalette } = useTheme();

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: 16 }}>
      <Text
        style={{
          ...TYPOGRAPHY.caption, color: colors.textSecondary,
          paddingHorizontal: 20, marginBottom: 12,
        }}
      >
        Pick a look for Cinewood. Each theme has its own light and dark version — your Color Mode setting still applies.
      </Text>

      {Object.entries(PALETTES).map(([key, pack]) => {
        const selected = paletteId === key;
        return (
          <Pressable
            key={key}
            onPress={() => { Haptics.selectionAsync(); setPalette(key); }}
            style={{
              flexDirection: 'row', alignItems: 'center', gap: 14,
              marginHorizontal: 16, marginVertical: 6,
              paddingHorizontal: 16, paddingVertical: 14,
              borderRadius: 16, borderWidth: 1,
              backgroundColor: colors.surface,
              borderColor: selected ? colors.primary : colors.border,
            }}
          >
            <View style={{ flexDirection: 'row', width: 40, justifyContent: 'center' }}>
              {pack.swatch.map((c, i) => (
                <View
                  key={i}
                  style={{
                    width: 18, height: 18, borderRadius: 9, backgroundColor: c,
                    marginLeft: i === 0 ? 0 : -6,
                    borderWidth: 2, borderColor: colors.surface,
                  }}
                />
              ))}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.text }}>{pack.label}</Text>
            </View>
            {selected && <Check size={20} color={colors.primary} />}
          </Pressable>
        );
      })}
    </View>
  );
}
