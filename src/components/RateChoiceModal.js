import React from 'react';
import { Modal, View, Text, StyleSheet } from 'react-native';
import { BlurView } from 'expo-blur';
import { Star, ListVideo } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, RADIUS } from '../theme/tokens';
import PressScale from './PressScale';

// Only ever shown for a show with more than one real season (season 0/
// "Specials" doesn't count, see ContentDetailScreen's seasonCount check).
// A single-season show or a movie never sees this; it goes straight to
// the normal RateModal, same as always.
export default function RateChoiceModal({ visible, onWholeShow, onPerSeason, onCancel }) {
  const colors = useThemeColors();

  return (
    <Modal visible={visible} transparent animationType="fade">
      <BlurView intensity={40} tint="dark" style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
          <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text, textAlign: 'center', marginBottom: 6 }}>
            How do you want to rate this?
          </Text>
          <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.textSecondary, textAlign: 'center', marginBottom: 20 }}>
            Rate it as a whole, or season by season, either way, one overall rating is what counts everywhere else.
          </Text>

          <PressScale
            onPress={() => { Haptics.selectionAsync(); onPerSeason(); }}
            style={[styles.option, { borderColor: colors.border, backgroundColor: colors.bg }]}
          >
            <ListVideo size={20} color={colors.primary} />
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.text }}>Rate each season</Text>
              <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 1 }}>We'll average them for you</Text>
            </View>
          </PressScale>

          <PressScale
            onPress={() => { Haptics.selectionAsync(); onWholeShow(); }}
            style={[styles.option, { borderColor: colors.border, backgroundColor: colors.bg, marginTop: 10 }]}
          >
            <Star size={20} color={colors.primary} />
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.text }}>Rate the whole show</Text>
              <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 1 }}>One rating, like usual</Text>
            </View>
          </PressScale>

          <PressScale onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onCancel(); }} style={styles.cancelLink} scaleTo={0.95}>
            <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption }}>Cancel</Text>
          </PressScale>
        </View>
      </BlurView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.30)', justifyContent: 'center', padding: 24 },
  card: { borderRadius: RADIUS.xl, padding: 24, borderWidth: 1 },
  option: { flexDirection: 'row', alignItems: 'center', padding: 14, borderRadius: RADIUS.md, borderWidth: 1 },
  cancelLink: { minHeight: 48, justifyContent: 'center', marginTop: 16, alignSelf: 'center' },
});
