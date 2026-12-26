import React, { useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { MotiView } from 'moti';
import { SlidersHorizontal, ChevronDown } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { SPACING, TYPOGRAPHY } from '../theme/tokens';

// Collapsed by default — a single "Filters" row with a live summary of
// what's currently selected. Tapping expands/collapses the actual filter
// controls. Used by ArenaScreen (Status/Result/Sort) and
// JudgeDirectoryScreen (Show/Sort).
//
// REWRITTEN: the first version used LayoutAnimation, which is known to be
// unreliable on Android (particularly under Hermes/the New Architecture) —
// it would often just snap instead of animating. This version measures the
// content's real height once via onLayout, then animates between 0 and
// that height with Moti (already a dependency, used elsewhere in the app
// e.g. ProfileScreen) — a plain Reanimated-backed timing animation, which
// actually animates consistently on both platforms.
export default function CollapsibleFilters({ title = 'Filters', summary, children, defaultOpen = false }) {
  const colors = useThemeColors();
  const [open, setOpen] = useState(defaultOpen);
  const [contentHeight, setContentHeight] = useState(0);
  const measured = contentHeight > 0;

  const toggle = () => {
    Haptics.selectionAsync();
    setOpen((o) => !o);
  };

  return (
    <View>
      <TouchableOpacity
        onPress={toggle}
        activeOpacity={0.7}
        className="flex-row items-center justify-between"
        style={{ paddingVertical: 10 }}
      >
        <View className="flex-row items-center" style={{ gap: 6, flex: 1, marginRight: SPACING.sm }}>
          <SlidersHorizontal size={14} color={colors.textSecondary} />
          <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.textSecondary }}>{title}</Text>
          {summary ? (
            <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, flexShrink: 1 }} numberOfLines={1}>
              · {summary}
            </Text>
          ) : null}
        </View>
        <MotiView animate={{ rotate: open ? '180deg' : '0deg' }} transition={{ type: 'timing', duration: 200 }}>
          <ChevronDown size={16} color={colors.textSecondary} />
        </MotiView>
      </TouchableOpacity>

      <MotiView
        animate={{ height: open ? contentHeight : 0, opacity: open ? 1 : 0 }}
        transition={{ type: 'timing', duration: 220 }}
        style={{ overflow: 'hidden' }}
      >
        {/* Rendered off-screen (absolute + invisible) purely to measure its
            natural height on first layout; once measured, the MotiView
            above animates toward that real number instead of guessing. */}
        <View
          onLayout={(e) => {
            if (!measured) setContentHeight(e.nativeEvent.layout.height);
          }}
          style={measured ? undefined : { position: 'absolute', opacity: 0 }}
        >
          {children}
        </View>
      </MotiView>
    </View>
  );
}
