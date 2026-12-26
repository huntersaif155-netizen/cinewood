import React, { useEffect, useRef } from 'react';
import { View, Text, Animated, Easing } from 'react-native';
import { Check } from 'lucide-react-native';
import { TYPOGRAPHY } from '../theme/tokens';

/**
 * A rounded progress track that animates smoothly to `progress` (0-1),
 * with optional milestone dots along the way. Used by the signup flow's
 * "account coming to life" bar and the profile-completion card.
 *
 * milestones: [{ label, reached }]
 */
export default function AnimatedProgressBar({ progress, milestones, colors, trackHeight = 10 }) {
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(anim, {
      toValue: progress,
      duration: 500,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [progress]);

  const width = anim.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });

  return (
    <View>
      <View
        style={{
          height: trackHeight,
          borderRadius: trackHeight / 2,
          backgroundColor: colors.border,
          overflow: 'hidden',
        }}
      >
        <Animated.View
          style={{
            width,
            height: '100%',
            borderRadius: trackHeight / 2,
            backgroundColor: colors.primary,
          }}
        />
      </View>

      {!!milestones?.length && (
        <View className="flex-row justify-between mt-2">
          {milestones.map((m) => (
            <View key={m.label} className="flex-row items-center gap-1">
              <View
                className="items-center justify-center rounded-full"
                style={{
                  width: 16,
                  height: 16,
                  backgroundColor: m.reached ? colors.success : colors.border,
                }}
              >
                {m.reached && <Check size={10} color="#fff" strokeWidth={3} />}
              </View>
              <Text
                style={{
                  ...TYPOGRAPHY.tiny,
                  color: m.reached ? colors.success : colors.textSecondary,
                }}
              >
                {m.label}
              </Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}
