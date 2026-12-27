import React, { useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, Modal, ScrollView, KeyboardAvoidingView, Platform,
} from 'react-native';
import { X, Plus, Trash2, BarChart3 } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { RADIUS, SPACING, shadow, TYPOGRAPHY } from '../theme/tokens';

const MAX_OPTIONS = 6;

export default function PollCreateModal({ visible, onClose, onSubmit, colors }) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [submitting, setSubmitting] = useState(false);

  const reset = () => {
    setQuestion('');
    setOptions(['', '']);
    setSubmitting(false);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const updateOption = (i, val) => {
    setOptions((prev) => prev.map((o, idx) => (idx === i ? val : o)));
  };

  const addOption = () => {
    if (options.length >= MAX_OPTIONS) return;
    Haptics.selectionAsync();
    setOptions((prev) => [...prev, '']);
  };

  const removeOption = (i) => {
    if (options.length <= 2) return;
    Haptics.selectionAsync();
    setOptions((prev) => prev.filter((_, idx) => idx !== i));
  };

  const validOptionCount = options.filter((o) => o.trim()).length;
  const canSubmit = question.trim().length > 0 && validOptionCount >= 2 && !submitting;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await onSubmit({ question: question.trim(), options: options.filter((o) => o.trim()) });
      reset();
      onClose();
    } catch (err) {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={handleClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.backdrop}
      >
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={handleClose} />
        <View style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.surface }, shadow(colors, 'float')]}>
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <BarChart3 size={18} color={colors.primary} />
              <Text style={[styles.title, { color: colors.text }]}>New poll</Text>
            </View>
            <TouchableOpacity onPress={handleClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <X size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 360 }}>
            <TextInput
              style={[styles.questionInput, { backgroundColor: colors.bg, color: colors.text, borderColor: colors.border }]}
              placeholder="Ask a question…"
              placeholderTextColor={colors.textSecondary}
              value={question}
              onChangeText={setQuestion}
              maxLength={140}
              multiline
            />

            {options.map((opt, i) => (
              <View key={i} style={styles.optionRow}>
                <TextInput
                  style={[styles.optionInput, { backgroundColor: colors.bg, color: colors.text, borderColor: colors.border }]}
                  placeholder={`Option ${i + 1}`}
                  placeholderTextColor={colors.textSecondary}
                  value={opt}
                  onChangeText={(v) => updateOption(i, v)}
                  maxLength={60}
                />
                {options.length > 2 && (
                  <TouchableOpacity onPress={() => removeOption(i)} style={styles.removeBtn}>
                    <Trash2 size={16} color={colors.lost} />
                  </TouchableOpacity>
                )}
              </View>
            ))}

            {options.length < MAX_OPTIONS && (
              <TouchableOpacity style={styles.addOptionBtn} onPress={addOption}>
                <Plus size={16} color={colors.primary} />
                <Text style={[styles.addOptionText, { color: colors.primary }]}>Add option</Text>
              </TouchableOpacity>
            )}
          </ScrollView>

          <TouchableOpacity
            style={[styles.submitBtn, { backgroundColor: canSubmit ? colors.primary : `${colors.primary}55` }]}
            onPress={handleSubmit}
            disabled={!canSubmit}
          >
            <Text style={styles.submitText}>{submitting ? 'Sending…' : 'Send poll'}</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.35)' },
  sheet: {
    borderTopLeftRadius: RADIUS.lg, borderTopRightRadius: RADIUS.lg, borderWidth: 1,
    padding: SPACING.base, paddingBottom: 28,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: SPACING.md },
  title: { fontSize: 17, fontFamily: 'Nunito-Bold' },
  questionInput: {
    borderWidth: 1, borderRadius: RADIUS.md, padding: SPACING.sm,
    ...TYPOGRAPHY.bodyBold, minHeight: 48, marginBottom: SPACING.md,
  },
  optionRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: SPACING.sm },
  optionInput: {
    flex: 1, borderWidth: 1, borderRadius: RADIUS.md, paddingHorizontal: SPACING.sm,
    paddingVertical: 10, ...TYPOGRAPHY.bodySmall,
  },
  removeBtn: { padding: 6 },
  addOptionBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8 },
  addOptionText: { ...TYPOGRAPHY.bodySmallBold },
  submitBtn: { borderRadius: RADIUS.pill, paddingVertical: 14, alignItems: 'center', marginTop: SPACING.sm },
  submitText: { color: '#fff', ...TYPOGRAPHY.bodyBold },
});
