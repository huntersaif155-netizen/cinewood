import { tabSwipeGuardProps } from '../services/tabSwipeLock';
import React from 'react';
import { View, Text, ScrollView, Pressable } from 'react-native';
import * as Haptics from 'expo-haptics';
import Animated, { useSharedValue, useAnimatedStyle, withTiming, withSpring } from 'react-native-reanimated';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';

// One chip's own animated bg/border/scale, a child component so each chip
// owns its own shared values (a hook can't conditionally animate N chips
// from one parent-level value without this). Crossfades color on
// select/deselect and gives a small press-in scale, instead of the
// instant color flip + no feedback this used to have everywhere it's used
// (Arena, Judge Directory, Ratings/Watchlist grid filters).
function Chip({ label, active, onPress, colors }) {
  const scale = useSharedValue(1);
  const style = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    backgroundColor: withTiming(active ? colors.primary : colors.surface, { duration: 180 }),
    borderColor: withTiming(active ? colors.primary : colors.border, { duration: 180 }),
  }));
  const textStyle = useAnimatedStyle(() => ({
    color: withTiming(active ? '#ffffff' : colors.text, { duration: 180 }),
  }));

  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => { scale.value = withSpring(0.94, { damping: 16, stiffness: 320 }); }}
      onPressOut={() => { scale.value = withSpring(1, { damping: 14, stiffness: 260 }); }}
    >
      <Animated.View style={[{ paddingVertical: 7, paddingHorizontal: 13, borderRadius: 999, borderWidth: 1 }, style]}>
        <Animated.Text style={[TYPOGRAPHY.captionBold, textStyle]}>{label}</Animated.Text>
      </Animated.View>
    </Pressable>
  );
}

// options: [{ value, label }]. `selected` is a single value (single-select)
// or an array of values (multi-select, pass multi=true). onChange receives
// the new value/array.
export function FilterChipRow({ options, selected, onChange, multi = false }) {
  const colors = useThemeColors();
  const selectedSet = multi ? new Set(selected) : null;

  const handlePress = (value) => {
    Haptics.selectionAsync();
    if (!multi) {
      onChange(value);
      return;
    }
    const set = new Set(selected);
    if (set.has(value)) set.delete(value); else set.add(value);
    onChange(Array.from(set));
  };

  return (
    <ScrollView horizontal {...tabSwipeGuardProps} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
      {options.map((opt) => {
        const active = multi ? selectedSet.has(opt.value) : selected === opt.value;
        return (
          <Chip
            // Keyed by label, not value: an "All"/default option commonly
            // uses value: undefined (see ArenaScreen/JudgeDirectoryScreen's
            // filter arrays), and key={undefined} is treated by React as no
            // key at all, "Each child in a list should have a unique key
            // prop" fires even with just one such option in the list, not
            // only on an actual duplicate. label is always a real string.
            key={opt.label}
            label={opt.label}
            active={active}
            onPress={() => handlePress(opt.value)}
            colors={colors}
          />
        );
      })}
    </ScrollView>
  );
}

// A labeled group, small caption above a FilterChipRow, used to stack
// several filter dimensions (genre, type, sort, ...) without them blurring
// together into one giant unlabeled row.
export function FilterGroup({ label, children }) {
  const colors = useThemeColors();
  return (
    <View style={{ marginBottom: 10 }}>
      <Text style={{ ...TYPOGRAPHY.overline, color: colors.textSecondary, marginBottom: 6 }}>
        {label}
      </Text>
      {children}
    </View>
  );
}
