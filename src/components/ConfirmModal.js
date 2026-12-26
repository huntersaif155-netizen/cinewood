import React from 'react';
import { View, Text, Modal, TouchableOpacity, StyleSheet } from 'react-native';
import { AlertTriangle } from 'lucide-react-native';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';

// Cinewood-themed replacement for the native Alert.alert confirm dialog —
// a simple centered card, since this is a quick yes/no rather than content
// to review.
export default function ConfirmModal({
  visible,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = true,
  onConfirm,
  onCancel,
}) {
  const colors = useThemeColors();

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          {destructive && (
            <View style={[styles.iconWrap, { backgroundColor: `${colors.lost}1A` }]}>
              <AlertTriangle size={22} color={colors.lost} />
            </View>
          )}
          <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
          {message ? <Text style={[styles.message, { color: colors.textSecondary }]}>{message}</Text> : null}

          <View style={styles.buttonRow}>
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={onCancel}
              style={[styles.button, { backgroundColor: colors.bg, borderColor: colors.border, borderWidth: 1 }]}
            >
              <Text style={[styles.buttonText, { color: colors.text }]}>{cancelLabel}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={onConfirm}
              style={[styles.button, { backgroundColor: destructive ? colors.lost : colors.primary }]}
            >
              <Text style={[styles.buttonText, { color: '#FFFFFF' }]}>{confirmLabel}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  card: { width: '100%', maxWidth: 340, borderRadius: 20, borderWidth: 1, padding: 22, alignItems: 'center' },
  iconWrap: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  title: { ...TYPOGRAPHY.headingXS, textAlign: 'center' },
  message: { ...TYPOGRAPHY.caption, textAlign: 'center', marginTop: 8, lineHeight: 19 },
  buttonRow: { flexDirection: 'row', gap: 10, marginTop: 20, width: '100%' },
  button: { flex: 1, borderRadius: 14, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  buttonText: { ...TYPOGRAPHY.bodySmallBold },
});
