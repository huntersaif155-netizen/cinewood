import React from 'react';
import { View, Text } from 'react-native';
import { Frosted } from '../Frostlight';
import { useThemeColors } from '../../theme/palette';
import { TYPOGRAPHY, SPACING, RADIUS, LAYOUT } from '../../theme/tokens';

// A titled block of content. `grouped` puts the children on one shared
// surface (native settings style) instead of giving each item its own card.
export default function Section({ title, footer, grouped, children, style }) {
  const colors = useThemeColors();
  return (
    <View style={[{ marginTop: LAYOUT.sectionGap, paddingHorizontal: LAYOUT.gutter }, style]}>
      {!!title && (
        <Text style={{ ...TYPOGRAPHY.title, color: colors.text, marginBottom: SPACING.md }}>{title}</Text>
      )}
      <View style={grouped ? { backgroundColor: colors.surface, borderRadius: RADIUS.md, overflow: 'hidden' } : null}>
        {children}
        {grouped ? <Frosted radius={RADIUS.md} depth={6} seed={(title || '').length + 3} /> : null}
      </View>
      {!!footer && (
        <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: SPACING.sm }}>{footer}</Text>
      )}
    </View>
  );
}
