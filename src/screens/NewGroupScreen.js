import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, FlatList, TouchableOpacity, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { Image } from 'expo-image';
import { Check } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { auth } from '../services/firebase';
import { getFriends, createGroupChat } from '../services/db';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import Buttercup from '../components/Buttercup';
import KeyboardScreen from '../components/KeyboardScreen';

// Pick 2+ friends, name the group, create it. Reuses the existing friends
// list, group members can only be drawn from people you're already
// friends with, same trust boundary as starting a 1:1 chat.
export default function NewGroupScreen({ navigation }) {
  const colors = useThemeColors();
  const user = auth.currentUser;
  const [friends, setFriends] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState({});
  const [groupName, setGroupName] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!user) return;
    getFriends(user.uid).then((f) => { setFriends(f); setLoading(false); });
  }, [user?.uid]);

  const toggle = (friendId) => {
    Haptics.selectionAsync();
    setSelected((prev) => ({ ...prev, [friendId]: !prev[friendId] }));
  };

  const selectedIds = Object.keys(selected).filter((id) => selected[id]);

  const handleCreate = async () => {
    if (selectedIds.length < 2) {
      return Alert.alert('Pick more people', 'A group needs at least 2 other friends.');
    }
    setCreating(true);
    try {
      const memberUsers = [
        { uid: user.uid, name: user.displayName || 'You', photoURL: user.photoURL || null },
        ...selectedIds.map((id) => {
          const f = friends.find((fr) => fr.id === id);
          return { uid: id, name: f?.name || 'Someone', photoURL: f?.photoURL || null };
        }),
      ];
      const chat = await createGroupChat({
        createdBy: user.uid,
        memberUsers,
        groupName: groupName.trim() || memberUsers.map((m) => m.name.split(' ')[0]).join(', '),
      });
      navigation.replace('Chat', {
        chatId: chat.id,
        title: chat.groupName,
        photoURL: null,
        isGroup: true,
      });
    } catch (err) {
      Alert.alert("Couldn't create group", err.message);
    } finally {
      setCreating(false);
    }
  };

  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <KeyboardScreen style={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={styles.nameWrap}>
        <TextInput
          style={[styles.nameInput, { backgroundColor: colors.surface, borderColor: colors.surface, color: colors.text }]}
          placeholder="Group name (optional)"
          placeholderTextColor={colors.textSecondary}
          value={groupName}
          onChangeText={setGroupName}
          maxLength={40}
        />
      </View>

      <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
        {selectedIds.length === 0 ? 'Select friends' : `${selectedIds.length} selected`}
      </Text>

      <FlatList
        data={friends}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 100 }}
        renderItem={({ item }) => {
          const isSelected = !!selected[item.id];
          return (
            <TouchableOpacity
              style={[styles.row, { borderBottomColor: colors.border }]}
              activeOpacity={0.7}
              onPress={() => toggle(item.id)}
            >
              {item.photoURL ? (
                <Image source={{ uri: item.photoURL }} style={styles.avatar} />
              ) : (
                <View style={[styles.avatar, styles.avatarFallback, { backgroundColor: colors.primary }]}>
                  <Text style={styles.avatarText}>{(item.name || '?')[0]?.toUpperCase()}</Text>
                </View>
              )}
              <Text style={{ flex: 1, marginLeft: 8, fontSize: 15, color: colors.text, fontFamily: 'Nunito' }}>{item.name}</Text>
              <View
                style={[
                  styles.checkbox,
                  { borderColor: colors.border },
                  isSelected && { backgroundColor: colors.primary, borderColor: colors.primary },
                ]}
              >
                {isSelected && <Check size={14} color="#fff" />}
              </View>
            </TouchableOpacity>
          );
        }}
        ListEmptyComponent={
          <View style={{ alignItems: 'center', marginTop: 32 }}>
            <Buttercup size={64} pose="sleepy" />
            <Text style={{ marginTop: 8, fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito', textAlign: 'center' }}>
              Add some friends first, you'll need at least 2 to start a group.
            </Text>
          </View>
        }
      />

      <View style={[styles.footer, { backgroundColor: colors.surface, borderTopColor: colors.border }]}>
        <TouchableOpacity
          style={[styles.createBtn, { backgroundColor: selectedIds.length < 2 ? `${colors.primary}66` : colors.primary }]}
          onPress={handleCreate}
          disabled={selectedIds.length < 2 || creating}
        >
          {creating ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <Text style={styles.createBtnText}>Create group</Text>
          )}
        </TouchableOpacity>
      </View>
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  nameWrap: { paddingHorizontal: 24, paddingTop: 16, paddingBottom: 8 },
  nameInput: {
    borderWidth: 1,
    borderRadius: 16, padding: 16, fontSize: 16, fontFamily: 'Nunito',
  },
  sectionLabel: { ...TYPOGRAPHY.captionBold, paddingHorizontal: 24, marginBottom: 4, textTransform: 'uppercase' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1 },
  avatar: { width: 42, height: 42, borderRadius: 21 },
  avatarFallback: { alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontFamily: 'Nunito-Bold' },
  checkbox: {
    width: 22, height: 22, borderRadius: 11, borderWidth: 2,
    alignItems: 'center', justifyContent: 'center',
  },
  footer: {
    position: 'absolute', bottom: 0, left: 0, right: 0,
    padding: 24, borderTopWidth: 1,
  },
  createBtn: { borderRadius: 16, paddingVertical: 14, alignItems: 'center' },
  createBtnText: { color: '#fff', ...TYPOGRAPHY.bodyBold },
});
