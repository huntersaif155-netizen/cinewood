import React, { useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { MotiView } from 'moti';
import { ChevronRight } from 'lucide-react-native';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';

// One settings row — a rounded card instead of a flat divided list line,
// with a light squeeze on press and a colored icon chip instead of a flat
// gray one. `danger` swaps the icon chip + label to the "lost" token.
// `value` renders a small secondary label before the chevron (e.g. the
// currently selected color mode, or a display name preview).
export default function SettingsRow({ Icon, label, value, onPress, danger, index = 0 }) {
  const colors = useThemeColors();
  const tintColor = danger ? colors.lost : colors.primary;
  // NOTE: Pressable's `style` is a STATIC object here, not a
  // `({ pressed }) => ({...})` function. This app's NativeWind setup wraps
  // core RN components (including Pressable) for className interop, and
  // that wrapper doesn't reliably resolve a function-valued style — it was
  // silently dropping the whole style object (flexDirection, padding, gap,
  // colors), which collapsed every row into an unstyled vertical stack
  // with the label's `flex: 1` shrinking to zero height (that's the "icon,
  // then blank gap, then chevron" stacking bug). Pressed feedback now goes
  // through local state into MotiView's `animate` prop instead, which
  // stays a plain object either way.
  const [pressed, setPressed] = useState(false);
  return (
    <MotiView
      from={{ opacity: 0, translateY: 8 }}
      animate={{ opacity: pressed ? 0.9 : 1, translateY: 0, scale: pressed ? 0.98 : 1 }}
      transition={{ type: 'timing', duration: 280, delay: index * 60 }}
    >
      <Pressable
        onPress={onPress}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          marginHorizontal: 16,
          marginVertical: 6,
          paddingHorizontal: 16,
          paddingVertical: 14,
          borderRadius: 16,
          borderWidth: 1,
          backgroundColor: colors.surface,
          borderColor: colors.border,
        }}
      >
        <View
          style={{
            width: 36,
            height: 36,
            borderRadius: 12,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: `${tintColor}1A`,
            borderWidth: 1,
            borderColor: `${tintColor}40`,
          }}
        >
          <Icon size={18} color={tintColor} />
        </View>
        <Text
          style={{
            flex: 1,
            ...TYPOGRAPHY.titleSmall,
            color: danger ? colors.lost : colors.text,
          }}
          numberOfLines={1}
        >
          {label}
        </Text>
        {!!value && (
          <Text
            style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, maxWidth: 140 }}
            numberOfLines={1}
          >
            {value}
          </Text>
        )}
        {!danger && <ChevronRight size={18} color={colors.textSecondary} />}
      </Pressable>
    </MotiView>
  );
}
