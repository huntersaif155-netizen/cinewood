import React from 'react';
import { View, Text, Modal, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import { BlurView } from 'expo-blur';
import { Check } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, RADIUS, SPACING } from '../theme/tokens';
import { WATCH_REGIONS } from '../services/watchRegion';

// Opened directly from a Settings row's onPress rather than via
// navigation.navigate, this is a self-contained modal, not a registered
// screen, so it doesn't need a navigator route added for it.
export default function WatchRegionModal({ visible, currentRegion, onSelect, onClose }) {
  const colors = useThemeColors();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <BlurView intensity={40} tint="dark" style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
          <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text, textAlign: 'center', marginBottom: 4 }}>
            Where to Watch region
          </Text>
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, textAlign: 'center', marginBottom: 14 }}>
            Streaming availability shown on a title's page will be for this region.
          </Text>
          <ScrollView style={{ maxHeight: 360 }} showsVerticalScrollIndicator={false}>
            {WATCH_REGIONS.map((r) => {
              const active = r.code === currentRegion;
              return (
                <TouchableOpacity
                  key={r.code}
                  onPress={() => { Haptics.selectionAsync(); onSelect(r.code); }}
                  style={[styles.row, { borderBottomColor: colors.border }]}
                >
                  <Text style={{ ...TYPOGRAPHY.body, color: colors.text }}>{r.label}</Text>
                  {active && <Check size={18} color={colors.primary} />}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
          <TouchableOpacity onPress={onClose} style={styles.cancelLink}>
            <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption }}>Close</Text>
          </TouchableOpacity>
        </View>
      </BlurView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.30)', justifyContent: 'center', padding: 24 },
  card: { borderRadius: RADIUS.xl, padding: 24, borderWidth: 1 },
  row: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: 12, borderBottomWidth: 1,
  },
  cancelLink: { minHeight: 48, justifyContent: 'center', alignItems: 'center', marginTop: SPACING.md },
});
