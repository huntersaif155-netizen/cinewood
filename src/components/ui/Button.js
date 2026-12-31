import React from 'react';
import { Text } from 'react-native';
import { Frosted } from '../Frostlight';
import PressScale from '../PressScale';
import { useThemeColors } from '../../theme/palette';
import { TYPOGRAPHY, SPACING, RADIUS, LAYOUT } from '../../theme/tokens';

// variant: 'primary' (one per screen), 'secondary' or 'plain'.
export default function Button({ label, onPress, variant = 'primary', disabled, style }) {
  const colors = useThemeColors();
  const background = { primary: colors.primary, secondary: colors.surfaceElevated, plain: 'transparent' }[variant];
  const textColor = { primary: colors.bg, secondary: colors.text, plain: colors.primary }[variant];
  return (
    <PressScale
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={[
        {
          minHeight: LAYOUT.touch,
          paddingHorizontal: SPACING.lg,
          borderRadius: RADIUS.pill,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: background,
        },
        style,
      ]}
    >
      <Text style={{ ...TYPOGRAPHY.button, color: textColor }}>{label}</Text>
      {variant !== 'plain' ? <Frosted radius={22} depth={4} seed={label?.length || 1} /> : null}
    </PressScale>
  );
}
