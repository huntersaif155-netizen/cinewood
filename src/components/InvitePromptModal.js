import React, { useRef, useState } from 'react';
import { View, Text, Modal, TextInput, TouchableOpacity, ActivityIndicator, FlatList, KeyboardAvoidingView, Platform } from 'react-native';
import { UserPlus, Check } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { searchUsersByUsername, setReferredBy } from '../services/db';

// Shown once, right after signup (see INVITE_PROMPT_PENDING_KEY / RootNavigator)
// — never mandatory, "Maybe later" always available. Reuses the same
// debounced searchUsersByUsername pattern as FriendsScreen/FriendsDropdown
// rather than a plain text field, so a typo doesn't silently store a wrong
// referrer.
export default function InvitePromptModal({ visible, userId, onDone }) {
  const colors = useThemeColors();
  const [text, setText] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState(null);
  const [saving, setSaving] = useState(false);
  const debounceRef = useRef(null);

  const runSearch = (value) => {
    setText(value);
    setPicked(null);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (!value.trim()) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    debounceRef.current = setTimeout(async () => {
      try {
        const found = await searchUsersByUsername(value, userId);
        setResults(found);
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 300);
  };

  const finish = async (referrerUid) => {
    setSaving(true);
    try {
      if (referrerUid) await setReferredBy(userId, referrerUid);
    } catch {
      // Non-critical — don't block the person from getting into the app over this.
    } finally {
      setSaving(false);
      onDone?.();
    }
  };

  return (
    <Modal visible={visible} animationType="fade" transparent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 24 }}>
          <View style={{ backgroundColor: colors.bg, borderRadius: 24, padding: 22 }}>
            <View style={{ alignItems: 'center', marginBottom: 14 }}>
              <View style={{
                width: 52, height: 52, borderRadius: 26, backgroundColor: colors.primary + '22',
                alignItems: 'center', justifyContent: 'center', marginBottom: 10,
              }}>
                <UserPlus size={24} color={colors.primary} />
              </View>
              <Text style={{ fontFamily: 'Fredoka-SemiBold', fontSize: 18, color: colors.text, textAlign: 'center' }}>
                Were you invited by a friend?
              </Text>
              <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, textAlign: 'center', marginTop: 4 }}>
                Search their username to connect your accounts.
              </Text>
            </View>

            <View style={{
              flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: colors.border,
              borderRadius: 14, paddingHorizontal: 14, marginBottom: 10,
            }}>
              <TextInput
                value={text}
                onChangeText={runSearch}
                placeholder="Their username"
                placeholderTextColor={colors.textSecondary}
                autoCapitalize="none"
                autoCorrect={false}
                style={{ flex: 1, paddingVertical: 12, ...TYPOGRAPHY.body, color: colors.text }}
              />
              {searching && <ActivityIndicator size="small" color={colors.textSecondary} />}
            </View>

            {results.length > 0 && (
              <FlatList
                data={results}
                keyExtractor={(item) => item.id}
                style={{ maxHeight: 180, marginBottom: 10 }}
                renderItem={({ item }) => {
                  const isPicked = picked === item.id;
                  return (
                    <TouchableOpacity
                      onPress={() => { Haptics.selectionAsync(); setPicked(item.id); }}
                      style={{
                        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
                        paddingVertical: 10, paddingHorizontal: 10, borderRadius: 12,
                        backgroundColor: isPicked ? colors.primary + '18' : 'transparent',
                      }}
                    >
                      <View>
                        <Text style={{ ...TYPOGRAPHY.bodySmallBold, color: colors.text }}>
                          {item.name || item.username}
                        </Text>
                        <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>
                          @{item.username}
                        </Text>
                      </View>
                      {isPicked && <Check size={18} color={colors.primary} />}
                    </TouchableOpacity>
                  );
                }}
              />
            )}

            <TouchableOpacity
              disabled={!picked || saving}
              onPress={() => finish(picked)}
              activeOpacity={0.9}
              style={{
                backgroundColor: colors.primary, borderRadius: 14, paddingVertical: 13,
                alignItems: 'center', marginBottom: 8, opacity: !picked || saving ? 0.5 : 1,
              }}
            >
              {saving ? <ActivityIndicator color="#FFFFFF" /> : (
                <Text style={{ ...TYPOGRAPHY.bodyBold, color: '#FFFFFF' }}>Connect</Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity disabled={saving} onPress={() => finish(null)} style={{ alignItems: 'center', paddingVertical: 8 }}>
              <Text style={{ ...TYPOGRAPHY.bodySmallBold, color: colors.textSecondary }}>
                Maybe later
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
