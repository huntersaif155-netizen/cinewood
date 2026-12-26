import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, FlatList, TouchableOpacity, TextInput,
  StyleSheet, Modal, Alert, ActivityIndicator,
} from 'react-native';
import { AlertCircle, Lightbulb, CheckCircle2, Circle, ShieldCheck, Plus, X } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { auth } from '../services/firebase';
import {
  getAllFeedback, addFeedback, editFeedback, deleteFeedback, setFeedbackDone,
FEEDBACK_ADMIN_EMAIL,
} from '../services/db';
import KeyboardScreen from '../components/KeyboardScreen';

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'complaint', label: 'Complaints' },
  { key: 'suggestion', label: 'Suggestions' },
];

function FeedbackCard({ item, isMine, isAdmin, onToggleDone, onEdit, onDelete, colors }) {
  const isComplaint = item.type === 'complaint';
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.surface },
        item.type === 'suggestion' && item.done && styles.cardDone,
      ]}
    >
      <View style={styles.cardTop}>
        <View
          style={[
            styles.typeBadge,
            { backgroundColor: isComplaint ? `${colors.lost}1F` : `${colors.primary}1F` },
          ]}
        >
          {isComplaint ? (
            <AlertCircle size={12} color={colors.lost} />
          ) : (
            <Lightbulb size={12} color={colors.primary} />
          )}
          <Text style={[styles.typeBadgeText, { color: isComplaint ? colors.lost : colors.primary }]}>
            {isComplaint ? 'Complaint' : 'Suggestion'}
          </Text>
        </View>

        {item.type === 'suggestion' && (
          <TouchableOpacity
            disabled={!isAdmin}
            onPress={() => onToggleDone(item)}
            style={styles.checkWrap}
          >
            {item.done ? (
              <CheckCircle2 size={22} color={colors.success} />
            ) : (
              <Circle size={22} color={isAdmin ? colors.primary : colors.textSecondary} />
            )}
          </TouchableOpacity>
        )}
      </View>

      <Text
        style={[
          styles.cardText,
          { color: colors.text },
          item.done && { textDecorationLine: 'line-through', color: colors.textSecondary },
        ]}
      >
        {item.text}
      </Text>

      <View style={styles.cardFooter}>
        <Text style={{ fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito' }}>
          {item.userName}{item.edited ? ' · edited' : ''}
        </Text>
        {isMine && (
          <View style={{ flexDirection: 'row', gap: 16 }}>
            <TouchableOpacity onPress={() => onEdit(item)}>
              <Text style={[styles.linkText, { color: colors.primary }]}>Edit</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => onDelete(item)}>
              <Text style={[styles.linkText, { color: colors.lost }]}>Delete</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </View>
  );
}

export default function FeedbackScreen() {
  const colors = useThemeColors();
  const user = auth.currentUser;
  const isAdmin = user?.email === FEEDBACK_ADMIN_EMAIL;

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');

  const [composeVisible, setComposeVisible] = useState(false);
  const [composeType, setComposeType] = useState('suggestion');
  const [composeText, setComposeText] = useState('');
  const [editingItem, setEditingItem] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const all = await getAllFeedback();
      setItems(all);
    } catch (err) {
      Alert.alert('Failed to load', err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const openCompose = (type = 'suggestion') => {
    setEditingItem(null);
    setComposeType(type);
    setComposeText('');
    setComposeVisible(true);
  };

  const openEdit = (item) => {
    setEditingItem(item);
    setComposeType(item.type);
    setComposeText(item.text);
    setComposeVisible(true);
  };

  const submit = async () => {
    const trimmed = composeText.trim();
    if (!trimmed) return Alert.alert('Say something first', 'Write your complaint or suggestion.');
    setSaving(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      if (editingItem) {
        await editFeedback(editingItem.id, { text: trimmed, type: composeType });
      } else {
        await addFeedback({
          type: composeType, text: trimmed,
          userId: user?.uid, userName: user?.displayName || 'Someone',
        });
      }
      setComposeVisible(false);
      await load();
    } catch (err) {
      Alert.alert('Failed to save', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (item) => {
    Alert.alert('Delete this?', 'This will remove it for everyone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: async () => {
          await deleteFeedback(item.id);
          setItems((prev) => prev.filter((i) => i.id !== item.id));
        },
      },
    ]);
  };

  const handleToggleDone = async (item) => {
    if (!isAdmin) return;
    Haptics.selectionAsync();
    const nextDone = !item.done;
    setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, done: nextDone } : i)));
    try {
      await setFeedbackDone(item.id, nextDone);
    } catch (err) {
      setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, done: !nextDone } : i)));
      Alert.alert('Failed to update', err.message);
    }
  };

  const filtered = items.filter((i) => filter === 'all' || i.type === filter);

  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={styles.filterRow}>
        {FILTERS.map((f) => (
          <TouchableOpacity
            key={f.key}
            style={[
              styles.filterChip,
              { backgroundColor: colors.surface, borderColor: colors.surface },
              filter === f.key && { backgroundColor: colors.primary, borderColor: colors.primary },
            ]}
            onPress={() => { Haptics.selectionAsync(); setFilter(f.key); }}
          >
            <Text style={[styles.filterChipText, { color: filter === f.key ? '#fff' : colors.textSecondary }]}>{f.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {isAdmin && (
        <View style={[styles.adminNote, { backgroundColor: `${colors.primary}1F` }]}>
          <ShieldCheck size={14} color={colors.primary} />
          <Text style={[styles.adminNoteText, { color: colors.primary }]}>You can mark suggestions as done</Text>
        </View>
      )}

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ padding: 24, gap: 8, paddingBottom: 100 }}
        renderItem={({ item }) => (
          <FeedbackCard
            item={item}
            isMine={item.userId === user?.uid}
            isAdmin={isAdmin}
            onToggleDone={handleToggleDone}
            onEdit={openEdit}
            onDelete={handleDelete}
            colors={colors}
          />
        )}
        ListEmptyComponent={
          <Text style={{ textAlign: 'center', marginTop: 32, fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito' }}>
            Nothing here yet, be the first to share one.
          </Text>
        }
      />

      <TouchableOpacity
        style={[styles.fab, { backgroundColor: colors.primary, shadowColor: colors.primary }]}
        activeOpacity={0.85}
        onPress={() => openCompose('suggestion')}
      >
        <Plus size={26} color="#fff" />
      </TouchableOpacity>

      <Modal visible={composeVisible} transparent animationType="slide" onRequestClose={() => setComposeVisible(false)}>
        <KeyboardScreen style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface }]}>
            <View style={styles.modalHeader}>
              <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text }}>{editingItem ? 'Edit' : 'New'}</Text>
              <TouchableOpacity onPress={() => setComposeVisible(false)}>
                <X size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.typeRow}>
              <TouchableOpacity
                style={[
                  styles.typeOption,
                  { backgroundColor: colors.bg, borderColor: colors.separator },
                  composeType === 'complaint' && { backgroundColor: colors.lost, borderColor: colors.lost },
                ]}
                onPress={() => setComposeType('complaint')}
              >
                <AlertCircle size={16} color={composeType === 'complaint' ? '#fff' : colors.textSecondary} />
                <Text style={[styles.typeOptionText, { color: composeType === 'complaint' ? '#fff' : colors.textSecondary }]}>Complaint</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.typeOption,
                  { backgroundColor: colors.bg, borderColor: colors.separator },
                  composeType === 'suggestion' && { backgroundColor: colors.primary, borderColor: colors.primary },
                ]}
                onPress={() => setComposeType('suggestion')}
              >
                <Lightbulb size={16} color={composeType === 'suggestion' ? '#fff' : colors.textSecondary} />
                <Text style={[styles.typeOptionText, { color: composeType === 'suggestion' ? '#fff' : colors.textSecondary }]}>Suggestion</Text>
              </TouchableOpacity>
            </View>

            <TextInput
              style={[styles.composeInput, { backgroundColor: colors.bg, borderColor: colors.separator, color: colors.text }]}
              placeholder={composeType === 'complaint' ? "What's wrong?" : 'What would make this better?'}
              placeholderTextColor={colors.textSecondary}
              value={composeText}
              onChangeText={setComposeText}
              multiline
              autoFocus
              maxLength={500}
            />

            <TouchableOpacity
              style={[styles.submitBtn, { backgroundColor: colors.primary }]}
              onPress={submit}
              disabled={saving}
            >
              {saving ? <ActivityIndicator size="small" color="#fff" /> : (
                <Text style={{ color: '#fff', fontFamily: 'Nunito-Bold' }}>{editingItem ? 'Save' : 'Post'}</Text>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardScreen>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  filterRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 24, paddingTop: 16 },
  filterChip: {
    paddingHorizontal: 16, paddingVertical: 7, borderRadius: 999,
    borderWidth: 1,
  },
  filterChipText: { ...TYPOGRAPHY.captionBold },
  adminNote: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    marginHorizontal: 24, marginTop: 8,
    borderRadius: 16, padding: 8,
  },
  adminNoteText: { ...TYPOGRAPHY.captionBold },
  card: {
    borderRadius: 22, padding: 16,
    borderWidth: 1,
  },
  cardDone: { opacity: 0.55 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  typeBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999,
  },
  typeBadgeText: { ...TYPOGRAPHY.overline },
  checkWrap: { padding: 2 },
  cardText: { marginTop: 8, lineHeight: 21, fontFamily: 'Nunito' },
  cardFooter: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    marginTop: 8,
  },
  linkText: { ...TYPOGRAPHY.captionBold },
  fab: {
    position: 'absolute', right: 24, bottom: 24,
    width: 52, height: 52, borderRadius: 26,
    alignItems: 'center', justifyContent: 'center',
    shadowOpacity: 0.5, shadowRadius: 10, elevation: 8,
  },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  modalCard: {
    borderTopLeftRadius: 22, borderTopRightRadius: 22,
    padding: 24,
  },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  typeRow: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  typeOption: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 10, borderRadius: 16, borderWidth: 1,
  },
  typeOptionText: { ...TYPOGRAPHY.captionBold },
  composeInput: {
    borderWidth: 1,
    borderRadius: 16, padding: 16,
    minHeight: 100, textAlignVertical: 'top', ...TYPOGRAPHY.body,
  },
  submitBtn: {
    marginTop: 16, borderRadius: 16,
    paddingVertical: 14, alignItems: 'center',
  },
});
