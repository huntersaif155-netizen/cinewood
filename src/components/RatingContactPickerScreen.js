import React, { useState, useEffect, useMemo } from 'react';
import { View, Text, TouchableOpacity, TextInput, FlatList, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { ChevronLeft, Search, Check, Users as UsersIcon } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, SPACING, RADIUS } from '../theme/tokens';
import { getFriends } from '../services/db';
import { auth } from '../services/firebase';

function Row({ item, selected, onToggle, colors }) {
  return (
    <TouchableOpacity
      activeOpacity={0.6}
      onPress={onToggle}
      style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: SPACING.sm }}
    >
      {item.photoURL ? (
        <Image source={{ uri: item.photoURL }} style={{ width: 44, height: 44, borderRadius: 22 }} />
      ) : (
        <View style={{
          width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primary,
          alignItems: 'center', justifyContent: 'center',
        }}>
          <Text style={{ color: '#fff', fontFamily: 'Nunito-Bold', fontSize: 17 }}>
            {(item.name || '?')[0]?.toUpperCase()}
          </Text>
        </View>
      )}
      <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.text, flex: 1, marginLeft: SPACING.sm }} numberOfLines={1}>
        {item.name}
      </Text>
      <View
        style={{
          width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
          backgroundColor: selected ? colors.primary : 'transparent',
          borderWidth: selected ? 0 : 1.5, borderColor: colors.border,
        }}
      >
        {selected && <Check size={14} color="#fff" strokeWidth={3} />}
      </View>
    </TouchableOpacity>
  );
}

// WhatsApp/Meta-style "select people" screen, vertical list of friends
// with their DPs, a search bar, tap to check/uncheck, Confirm at the
// bottom commits the choice back. Nothing is applied until Confirm is
// tapped, backing out with the chevron discards whatever was toggled
// this visit, same as every contact-picker pattern this is modeled on.
export default function RatingContactPickerScreen({ initialSelectedIds, onConfirm, onBack }) {
  const colors = useThemeColors();
  const [friends, setFriends] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [workingIds, setWorkingIds] = useState(initialSelectedIds);

  useEffect(() => {
    // Re-seed the working set each time this screen is entered, so a
    // discard-via-back truly discards rather than carrying over partial
    // taps from a previous visit.
    setWorkingIds(initialSelectedIds);
  }, [initialSelectedIds]);

  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid) { setLoading(false); return; }
    getFriends(uid).then((f) => { setFriends(f); setLoading(false); }).catch(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return friends;
    return friends.filter((f) => (f.name || '').toLowerCase().includes(q));
  }, [friends, search]);

  const toggle = (id) => {
    Haptics.selectionAsync();
    setWorkingIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: SPACING.sm }}>
        <TouchableOpacity
          onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onBack(); }}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          style={{ padding: 2 }}
        >
          <ChevronLeft size={22} color={colors.text} />
        </TouchableOpacity>
        <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.text, flex: 1, textAlign: 'center', marginRight: 22 }}>
          Select people
        </Text>
      </View>

      <View
        style={{
          flexDirection: 'row', alignItems: 'center', backgroundColor: colors.bg,
          borderRadius: RADIUS.pill, paddingHorizontal: SPACING.sm, marginBottom: SPACING.sm,
          borderWidth: 1, borderColor: colors.border,
        }}
      >
        <Search size={14} color={colors.textSecondary} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search"
          placeholderTextColor={colors.textSecondary}
          style={{ flex: 1, paddingVertical: 8, paddingHorizontal: SPACING.xs, color: colors.text, ...TYPOGRAPHY.bodySmall }}
        />
      </View>

      <View style={{ maxHeight: 280 }}>
        {loading ? (
          <View style={{ paddingVertical: SPACING.lg, alignItems: 'center' }}>
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : filtered.length === 0 ? (
          <View style={{ paddingVertical: SPACING.lg, alignItems: 'center' }}>
            <UsersIcon size={24} color={colors.textSecondary} />
            <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: SPACING.xs }}>
              {friends.length === 0 ? "You don't have any friends yet" : 'No matches'}
            </Text>
          </View>
        ) : (
          <FlatList
            data={filtered}
            keyExtractor={(f) => f.id}
            showsVerticalScrollIndicator={false}
            renderItem={({ item }) => (
              <Row item={item} selected={workingIds.includes(item.id)} onToggle={() => toggle(item.id)} colors={colors} />
            )}
          />
        )}
      </View>

      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); onConfirm(workingIds); }}
        style={{
          marginTop: SPACING.sm, borderRadius: RADIUS.sm, paddingVertical: 12,
          alignItems: 'center', backgroundColor: colors.primary,
        }}
      >
        <Text style={{ color: '#fff', ...TYPOGRAPHY.bodyBold }}>
          Confirm{workingIds.length > 0 ? ` (${workingIds.length})` : ''}
        </Text>
      </TouchableOpacity>
    </View>
  );
}
