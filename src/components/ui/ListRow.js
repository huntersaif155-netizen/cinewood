import React, { useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { useThemeColors } from '../../theme/palette';
import { TYPOGRAPHY, SPACING, LAYOUT, ICON } from '../../theme/tokens';

// One row inside <Section grouped>. Pass `last` to hide the divider.
// Style stays a plain object because NativeWind can drop function styles.
export default function ListRow({ Icon, label, subtitle, value, onPress, danger, last }) {
  const colors = useThemeColors();
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: SPACING.base,
        backgroundColor: pressed ? colors.surfaceElevated : 'transparent',
      }}
    >
      {!!Icon && (
        <View style={{ width: 28, marginRight: SPACING.md }}>
          <Icon size={ICON.size} strokeWidth={ICON.stroke} color={danger ? colors.lost : colors.primary} />
        </View>
      )}
      <View
        style={{
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: SPACING.sm,
          minHeight: LAYOUT.rowHeight,
          paddingVertical: SPACING.sm,
          paddingRight: SPACING.base,
          borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
          borderBottomColor: colors.separator,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text style={{ ...TYPOGRAPHY.body, color: danger ? colors.lost : colors.text }}>{label}</Text>
          {!!subtitle && <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>{subtitle}</Text>}
        </View>
        {!!value && (
          <Text numberOfLines={1} style={{ ...TYPOGRAPHY.bodySmall, color: colors.textSecondary, maxWidth: 140 }}>
            {value}
          </Text>
        )}
        {!!onPress && !danger && <ChevronRight size={ICON.small} color={colors.textSecondary} />}
      </View>
    </Pressable>
  );
}
