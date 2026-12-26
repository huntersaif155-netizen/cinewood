import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { MotiView, AnimatePresence } from 'moti';
import { Sparkles } from 'lucide-react-native';
import Buttercup from './Buttercup';
import Confetti from './Confetti';
import AnimatedProgressBar from './AnimatedProgressBar';
import { TYPOGRAPHY } from '../theme/tokens';

// Rewarding, not naggy, a rounded card with a live progress bar and the
// couple of things left to do. When `celebrating` is true (the moment the
// user crosses 100%), Buttercup pops up with confetti and a congrats
// message instead of the usual checklist.
export default function ProfileCompletionCard({ percent, remaining, celebrating, onCompleteNow, colors }) {
  if (celebrating) {
    return (
      <View
        className="rounded-2xl border p-5 mb-5 items-center overflow-hidden"
        style={{ backgroundColor: colors.surface, borderColor: colors.surface }}
      >
        <Confetti />
        <Buttercup pose="excited" size={80} />
        <Text style={{ ...TYPOGRAPHY.headingXS, color: colors.text, marginTop: 10, textAlign: 'center' }}>
          Profile complete!
        </Text>
        <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 4, textAlign: 'center' }}>
          You're all set up. Buttercup is proud of you. 🍿
        </Text>
      </View>
    );
  }

  return (
    <AnimatePresence>
      {percent < 100 && (
        <MotiView
          from={{ opacity: 0, translateY: 8 }}
          animate={{ opacity: 1, translateY: 0 }}
          exit={{ opacity: 0, scale: 0.95 }}
          transition={{ type: 'timing', duration: 300 }}
          className="rounded-2xl border p-4 mb-5"
          style={{ backgroundColor: colors.surface, borderColor: colors.surface }}
        >
          <View className="flex-row items-center gap-2 mb-1">
            <Sparkles size={15} color={colors.primary} />
            <Text style={{ ...TYPOGRAPHY.bodySmallBold, color: colors.text }}>
              Your profile is {percent}% complete
            </Text>
          </View>
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginBottom: 12 }}>
            A couple more touches and it's all yours.
          </Text>

          <AnimatedProgressBar progress={percent / 100} colors={colors} />

          <View className="mt-3" style={{ gap: 4 }}>
            {remaining.map((task) => (
              <Text key={task} style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>
                •  {task}
              </Text>
            ))}
          </View>

          <TouchableOpacity
            className="rounded-xl mt-3 py-2.5 items-center"
            style={{ backgroundColor: colors.primary }}
            onPress={onCompleteNow}
            activeOpacity={0.85}
          >
            <Text style={{ ...TYPOGRAPHY.captionBold, color: '#fff' }}>Finish setting up</Text>
          </TouchableOpacity>
        </MotiView>
      )}
    </AnimatePresence>
  );
}
