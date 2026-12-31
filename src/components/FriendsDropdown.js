import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, TextInput, TouchableOpacity, TouchableWithoutFeedback, ScrollView, StyleSheet, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { Search, CheckCircle2, Clock, UserPlus, Check, X, ChevronRight } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, RADIUS, SPACING } from '../theme/tokens';
import {
  searchUsersByUsername, sendFriendRequest, getIncomingFriendRequests,
  respondToFriendRequest, getFriends, getFriendshipStatus,
} from '../services/db';

function Avatar({ uri, name, size = 36, colors }) {
  return uri ? (
    <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2 }} />
  ) : (
    <View style={{
      width: size, height: size, borderRadius: size / 2,
      backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center',
    }}>
      <Text style={{ color: '#fff', fontFamily: 'Nunito-Bold', fontSize: size * 0.4 }}>
        {(name || '?')[0]?.toUpperCase()}
      </Text>
    </View>
  );
}

export default function FriendsDropdown({ visible, onClose, user, navigation, onRequestsChanged }) {
  const colors = useThemeColors();
  const [searchText, setSearchText] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [statusByUser, setStatusByUser] = useState({});
  const [searching, setSearching] = useState(false);
  const [incoming, setIncoming] = useState([]);
  const [friends, setFriends] = useState([]);
  const [loading, setLoading] = useState(true);
  const debounceRef = useRef(null);

  useEffect(() => {
    if (!visible || !user) return;
    setLoading(true);
    Promise.all([getIncomingFriendRequests(user.uid), getFriends(user.uid)]).then(([inc, fr]) => {
      setIncoming(inc);
      setFriends(fr);
      setLoading(false);
    });
  }, [visible, user]);

  const runSearch = (text) => {
    setSearchText(text);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (!text.trim()) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    debounceRef.current = setTimeout(async () => {
      try {
        const results = await searchUsersByUsername(text, user.uid);
        setSearchResults(results);
        const statuses = await Promise.all(results.map((u) => getFriendshipStatus(user.uid, u.id)));
        const map = {};
        results.forEach((u, i) => { map[u.id] = statuses[i]; });
        setStatusByUser((prev) => ({ ...prev, ...map }));
      } finally {
        setSearching(false);
      }
    }, 300);
  };

  const handleAdd = async (target) => {
    Haptics.selectionAsync();
    setStatusByUser((prev) => ({ ...prev, [target.id]: 'outgoing' }));
    await sendFriendRequest({
      fromUid: user.uid,
      fromName: user.displayName || 'Someone',
      fromPhotoURL: user.photoURL || null,
      toUid: target.id,
    }).catch(() => setStatusByUser((prev) => ({ ...prev, [target.id]: 'none' })));
  };

  const handleRespond = async (request, accept) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setIncoming((prev) => prev.filter((r) => r.id !== request.id));
    onRequestsChanged?.((count) => Math.max(0, count - 1));
    await respondToFriendRequest(request.id, accept);
    if (accept) {
      getFriends(user.uid).then(setFriends);
    }
  };

  const goToProfile = (id, name) => {
    onClose();
    navigation.navigate('PublicProfile', { userId: id, userName: name });
  };

  const seeAll = () => {
    onClose();
    navigation.navigate('Friends');
  };

  const pillAccentStyle = { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, backgroundColor: colors.primary, paddingHorizontal: SPACING.sm, paddingVertical: 6, borderRadius: RADIUS.pill };
  const pillMutedStyle = { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, backgroundColor: colors.bg, paddingHorizontal: SPACING.sm, paddingVertical: 5, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: colors.border };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={[StyleSheet.absoluteFillObject, { backgroundColor: 'rgba(0,0,0,0.4)' }]} />
      </TouchableWithoutFeedback>

      <View
        style={{
          position: 'absolute', top: 90, right: 12, left: 12,
          backgroundColor: colors.surface, borderRadius: RADIUS.card,
          borderWidth: 1, borderColor: colors.border,
          padding: SPACING.sm, maxHeight: 460,
          shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 16, shadowOffset: { width: 0, height: 8 },
          elevation: 12,
        }}
      >
        <View
          className="flex-row items-center gap-2 rounded-xl border px-2 mb-1"
          style={{ backgroundColor: colors.bg, borderColor: colors.separator, paddingVertical: SPACING.sm }}
        >
          <Search size={16} color={colors.textSecondary} />
          <TextInput
            style={{ flex: 1, color: colors.text, ...TYPOGRAPHY.bodySmall }}
            placeholder="Search people…"
            placeholderTextColor={colors.textSecondary}
            value={searchText}
            onChangeText={runSearch}
            autoFocus
          />
          {searching && <ActivityIndicator size="small" color={colors.primary} />}
        </View>

        {loading ? (
          <ActivityIndicator color={colors.primary} style={{ marginVertical: 20 }} />
        ) : (
          <ScrollView style={{ maxHeight: 340 }} keyboardShouldPersistTaps="handled">
            {searchText.trim() ? (
              searchResults.length === 0 && !searching ? (
                <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, padding: SPACING.md }}>No people found.</Text>
              ) : (
                searchResults.map((u) => {
                  const status = statusByUser[u.id] || 'none';
                  return (
                    <TouchableOpacity key={u.id} className="flex-row items-center px-2 py-1.5" onPress={() => goToProfile(u.id, u.name)}>
                      <Avatar uri={u.photoURL} name={u.name} colors={colors} />
                      <Text style={{ flex: 1, marginLeft: SPACING.sm, ...TYPOGRAPHY.bodyBold, color: colors.text }} numberOfLines={1}>
                        {u.name}
                      </Text>
                      {status === 'friends' ? (
                        <View style={pillMutedStyle}>
                          <CheckCircle2 size={13} color={colors.success} />
                          <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.overline }}>Friends</Text>
                        </View>
                      ) : status === 'outgoing' ? (
                        <View style={pillMutedStyle}>
                          <Clock size={13} color={colors.textSecondary} />
                          <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.overline }}>Requested</Text>
                        </View>
                      ) : status === 'incoming' ? (
                        <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.overline }}>Respond below</Text>
                      ) : (
                        <TouchableOpacity style={pillAccentStyle} onPress={() => handleAdd(u)}>
                          <UserPlus size={13} color="#fff" />
                          <Text style={{ color: '#fff', ...TYPOGRAPHY.overline }}>Add</Text>
                        </TouchableOpacity>
                      )}
                    </TouchableOpacity>
                  );
                })
              )
            ) : (
              <View>
                {incoming.length > 0 && (
                  <View>
                    <Text style={{ color: colors.text, ...TYPOGRAPHY.captionBold, paddingHorizontal: SPACING.sm, paddingTop: SPACING.sm, paddingBottom: SPACING.xs }}>
                      Requests
                    </Text>
                    {incoming.map((item) => (
                      <View key={item.id} className="flex-row items-center px-2 py-1.5">
                        <Avatar uri={item.fromPhotoURL} name={item.fromName} colors={colors} />
                        <Text style={{ flex: 1, marginLeft: SPACING.sm, ...TYPOGRAPHY.bodyBold, color: colors.text }} numberOfLines={1}>
                          {item.fromName}
                        </Text>
                        <TouchableOpacity onPress={() => handleRespond(item, false)}>
                          <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.overline, marginRight: SPACING.sm }}>Decline</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={{
                            width: 26, height: 26, borderRadius: 13, marginRight: 6,
                            backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border,
                            alignItems: 'center', justifyContent: 'center',
                          }}
                          onPress={() => handleRespond(item, false)}
                        >
                          <X size={15} color={colors.textSecondary} />
                        </TouchableOpacity>
                        <TouchableOpacity style={pillAccentStyle} onPress={() => handleRespond(item, true)}>
                          <Check size={13} color="#fff" />
                          <Text style={{ color: '#fff', ...TYPOGRAPHY.overline }}>Accept</Text>
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                )}

                <Text style={{ color: colors.text, ...TYPOGRAPHY.captionBold, paddingHorizontal: SPACING.sm, paddingTop: SPACING.sm, paddingBottom: SPACING.xs }}>
                  Friends ({friends.length})
                </Text>
                {friends.length === 0 ? (
                  <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, padding: SPACING.md }}>
                    No friends yet, search above.
                  </Text>
                ) : (
                  friends.slice(0, 6).map((f) => (
                    <TouchableOpacity key={f.id} className="flex-row items-center px-2 py-1.5" onPress={() => goToProfile(f.id, f.name)}>
                      <Avatar uri={f.photoURL} name={f.name} colors={colors} />
                      <Text style={{ flex: 1, marginLeft: SPACING.sm, ...TYPOGRAPHY.bodyBold, color: colors.text }} numberOfLines={1}>
                        {f.name}
                      </Text>
                    </TouchableOpacity>
                  ))
                )}
                <TouchableOpacity
                  onPress={seeAll}
                  className="flex-row items-center justify-center gap-1 border-t"
                  style={{ paddingVertical: SPACING.sm, marginTop: SPACING.xs, borderColor: colors.border }}
                >
                  <Text style={{ color: colors.primary, fontFamily: 'Nunito-Bold' }}>See all friends</Text>
                  <ChevronRight size={16} color={colors.primary} />
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>
        )}
      </View>
    </Modal>
  );
}
