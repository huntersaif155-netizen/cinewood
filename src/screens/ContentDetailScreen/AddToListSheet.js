import React, { useEffect, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, TouchableWithoutFeedback, ActivityIndicator, ScrollView, StyleSheet } from 'react-native';
import { AnimatePresence, MotiView } from 'moti';
import * as Haptics from 'expo-haptics';
import { AlertCircle, Check, ListVideo, Plus } from 'lucide-react-native';
import { useThemeColors } from '../../theme/palette';
import { RADIUS, TYPOGRAPHY, SPACING } from '../../theme/tokens';
// getUserLists and addItemToList both already exist in services/db (used by
// My Lists / list detail screens) — this sheet just reuses them.
import { getUserLists, addItemToList, removeItemFromList } from '../../services/db';

// uid is passed down from ContentDetailScreen (which already has the
// signed-in user) rather than re-reading auth.currentUser in here — this
// sheet used to grab it fresh on open, which could occasionally still be
// null right as the modal mounts, silently producing an empty list.
export default function AddToListSheet({ visible, onClose, content, uid }) {
  const colors = useThemeColors();
  const [loading, setLoading] = useState(true);
  const [lists, setLists] = useState([]);
  const [addedIds, setAddedIds] = useState(new Set());
  const [busyId, setBusyId] = useState(null);
  const [loadError, setLoadError] = useState(null); // null | error message string

  const loadLists = () => {
    if (!uid) { setLoading(false); setLoadError('Not signed in yet — try again in a second.'); return; }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    getUserLists(uid)
      .then((result) => {
        if (cancelled) return;
        const items = Array.isArray(result) ? result : (result?.lists || []);
        setLists(items);
        const already = items.filter((l) => (l.items || []).some((i) => i.contentId === content?.id)).map((l) => l.id);
        setAddedIds(new Set(already));
      })
      .catch((e) => {
        if (cancelled) return;
        // Logged AND shown on-screen (not just console) — this used to
        // fail silently into a plain "no lists yet", which looked
        // identical to genuinely having zero lists and made it impossible
        // to tell the two apart from the UI.
        console.warn('AddToListSheet: failed to load lists', e);
        setLists([]);
        setLoadError(e?.message || 'Something went wrong loading your lists.');
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  };

  useEffect(() => {
    if (!visible) return;
    return loadLists();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, uid]);

  const handleToggle = async (list) => {
    if (busyId) return;
    Haptics.selectionAsync();
    const isAdded = addedIds.has(list.id);
    setBusyId(list.id);
    try {
      if (isAdded) {
        await removeItemFromList(list.id, content?.id);
        setAddedIds((prev) => { const next = new Set(prev); next.delete(list.id); return next; });
      } else {
        await addItemToList(list.id, {
          contentId: content?.id,
          name: content?.name,
          thumbnailUrl: content?.thumbnailUrl,
          mediaType: content?.mediaType || null,
          year: content?.year ?? null,
        });
        setAddedIds((prev) => new Set(prev).add(list.id));
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <AnimatePresence>
        {visible && (
          <View style={StyleSheet.absoluteFill}>
            <TouchableWithoutFeedback onPress={onClose}>
              <MotiView
                from={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ type: 'timing', duration: 160 }}
                style={styles.backdrop}
              />
            </TouchableWithoutFeedback>

            <MotiView
              from={{ translateY: 340 }}
              animate={{ translateY: 0 }}
              exit={{ translateY: 340 }}
              transition={{ type: 'spring', damping: 20, mass: 0.8 }}
              style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.border }]}
            >
              <View style={styles.grabber} />
              <Text style={[styles.title, { color: colors.text }]}>Add to a list</Text>

              {loading ? (
                <ActivityIndicator color={colors.primary} style={{ marginVertical: SPACING.xl }} />
              ) : loadError ? (
                <View style={{ alignItems: 'center', marginVertical: SPACING.xl, paddingHorizontal: SPACING.md }}>
                  <AlertCircle size={22} color={colors.lost} />
                  <Text style={[styles.emptyText, { color: colors.text, marginTop: SPACING.sm, marginBottom: 4 }]}>
                    Couldn't load your lists.
                  </Text>
                  <Text style={[styles.emptyText, { color: colors.textSecondary, fontSize: 11.5, marginBottom: SPACING.sm }]}>
                    {loadError}
                  </Text>
                  <TouchableOpacity onPress={loadLists} style={[styles.doneBtn, { backgroundColor: colors.primary, paddingHorizontal: SPACING.xl }]}>
                    <Text style={styles.doneBtnText}>Try again</Text>
                  </TouchableOpacity>
                </View>
              ) : lists.length === 0 ? (
                <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                  You don't have any lists yet.
                </Text>
              ) : (
                <ScrollView style={{ maxHeight: 320 }} showsVerticalScrollIndicator={false}>
                  {lists.map((list) => {
                    const added = addedIds.has(list.id);
                    return (
                      <TouchableOpacity
                        key={list.id}
                        onPress={() => handleToggle(list)}
                        activeOpacity={0.75}
                        style={[styles.row, { borderColor: colors.border }]}
                        disabled={busyId === list.id}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, flex: 1 }}>
                          <ListVideo size={18} color={colors.primary} />
                          <Text style={[styles.rowText, { color: colors.text }]} numberOfLines={1}>{list.title}</Text>
                        </View>
                        {busyId === list.id ? (
                          <ActivityIndicator size="small" color={colors.primary} />
                        ) : added ? (
                          <Check size={18} color={colors.primary} />
                        ) : (
                          <Plus size={18} color={colors.textSecondary} />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}

              <TouchableOpacity onPress={onClose} style={[styles.doneBtn, { backgroundColor: colors.primary }]}>
                <Text style={styles.doneBtnText}>Done</Text>
              </TouchableOpacity>
            </MotiView>
          </View>
        )}
      </AnimatePresence>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(6,10,16,0.6)' },
  sheet: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    borderTopLeftRadius: RADIUS.lg, borderTopRightRadius: RADIUS.lg,
    borderWidth: 1, borderBottomWidth: 0,
    padding: SPACING.lg, paddingBottom: SPACING.xl,
  },
  grabber: {
    width: 36, height: 4, borderRadius: 2, backgroundColor: 'rgba(150,150,150,0.4)',
    alignSelf: 'center', marginBottom: SPACING.md,
  },
  title: { fontFamily: 'Nunito-Bold', fontSize: 17, marginBottom: SPACING.md },
  emptyText: { ...TYPOGRAPHY.body, textAlign: 'center', marginVertical: SPACING.xl },
  row: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: 12, borderBottomWidth: 1,
  },
  rowText: { fontFamily: 'Nunito-Bold', fontSize: 14.5, flex: 1 },
  doneBtn: {
    marginTop: SPACING.md, borderRadius: RADIUS.pill,
    paddingVertical: 12, alignItems: 'center',
  },
  doneBtnText: { color: '#fff', fontFamily: 'Nunito-Bold', fontSize: 15 },
});
