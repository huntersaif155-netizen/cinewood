import React from 'react';
import { View, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme/theme';

// stars: current value 0-10. onChange: fn(newValue) or null for read-only display.
export default function StarRating({ stars = 0, onChange = null, size = 28 }) {
  const isInteractive = typeof onChange === 'function';

  return (
    <View style={styles.row}>
      {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => {
        const earned = n <= stars;
        const StarWrapper = isInteractive ? TouchableOpacity : View;
        return (
          <StarWrapper
            key={n}
            onPress={isInteractive ? () => onChange(n) : undefined}
            activeOpacity={0.7}
          >
            <Ionicons
              name="star"
              size={size}
              color={earned ? colors.starEarned : colors.starLost}
              style={styles.star}
            />
          </StarWrapper>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap' },
  star: { marginRight: 2, marginBottom: 4 },
});
