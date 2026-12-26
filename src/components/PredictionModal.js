import React, { useState } from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { BlurView } from 'expo-blur';
import { Sparkles } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';

const SCORES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

// Fully optional — "Skip" is just as valid a path as picking a number, and
// both lead straight into the normal RateModal. Only shown before a
// title's FIRST rating (predicting an edit of an existing rating doesn't
// make sense — see ContentDetailScreen).
export default function PredictionModal({ visible, onPredict, onSkip }) {
  const colors = useThemeColors();
  const [selected, setSelected] = useState(null);

  const handlePick = (n) => {
    Haptics.selectionAsync();
    setSelected(n);
  };

  const handleContinue = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (selected != null) onPredict(selected);
    else onSkip();
    setSelected(null);
  };

  return (
    <Modal visible={visible} transparent animationType="fade">
      <BlurView intensity={45} tint="dark" style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <Sparkles size={18} color={colors.primary} />
            <Text style={{ color: colors.text, ...TYPOGRAPHY.headingXS }}>
              Quick guess?
            </Text>
          </View>
          <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, marginBottom: 16 }}>
            How do you think you'll rate this? Totally optional.
          </Text>

          <View style={styles.grid}>
            {SCORES.map((n) => {
              const active = selected === n;
              return (
                <TouchableOpacity
                  key={n}
                  onPress={() => handlePick(n)}
                  activeOpacity={0.8}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? colors.primary : colors.bg,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Text style={{ color: active ? '#fff' : colors.text, ...TYPOGRAPHY.bodySmallBold }}>{n}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={{ flexDirection: 'row', gap: 10, marginTop: 20 }}>
            <TouchableOpacity
              onPress={() => { Haptics.selectionAsync(); setSelected(null); onSkip(); }}
              activeOpacity={0.8}
              style={[styles.btn, { backgroundColor: colors.bg, borderColor: colors.border, borderWidth: 1 }]}
            >
              <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.bodySmallBold }}>Skip</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleContinue}
              activeOpacity={0.85}
              style={[styles.btn, { backgroundColor: colors.primary }]}
            >
              <Text style={{ color: '#fff', ...TYPOGRAPHY.bodySmallBold }}>
                {selected != null ? `Predict ${selected}` : 'Continue'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </BlurView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 360, borderRadius: 24, borderWidth: 1, padding: 22 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { width: 44, height: 44, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  btn: { flex: 1, borderRadius: 14, paddingVertical: 13, alignItems: 'center' },
});
