import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TextInput, FlatList, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { Compass, Search, UserPlus } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { auth } from '../services/firebase';
import {
  getPeopleOnCinewood,
  getPresenceForUsers,
  sendFriendRequest,
  getFriendshipStatus,
} from '../services/db';
import { isPresenceOnline } from '../services/presence';

function Avatar({ uri, name, size = 46, colors, online }) {
  const dotSize = Math.max(10, Math.round(size * 0.28));
  return (
    <View style={{ width: size, height: size }}>
      {uri ? (
        <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2 }} contentFit="cover" transition={150} cachePolicy="memory-disk" />
      ) : (
        <View
          style={{
            width: size, height: size, borderRadius: size / 2, backgroundColor: colors.primary,
            alignItems: 'center', justifyContent: 'center',
          }}
        >
          <Text style={{ color: '#fff', fontFamily: 'Nunito-Bold', fontSize: size * 0.4 }}>
            {(name || '?')[0]?.toUpperCase()}
          </Text>
        </View>
      )}
      {online && (
        <View
          style={{
            position: 'absolute', right: -1, bottom: -1, width: dotSize, height: dotSize,
            borderRadius: dotSize / 2, backgroundColor: '#3CCB6E',
            borderWidth: 2, borderColor: colors.bg,
          }}
        />
      )}
    </View>
  );
}

export default function PeopleOnCinewoodScreen({ navigation }) {
  const colors = useThemeColors();
  const user = auth.currentUser;
  const [people, setPeople] = useState([]);
  const [presenceByUser, setPresenceByUser] = useState({});
  const [statusByUser, setStatusByUser] = useState({});
  const [loading, setLoading] = useState(true);
  // The full list is already loaded client-side, so "search" here is a
  // local filter — but it's still debounced (300ms, matching FriendsScreen's
  // server search) so a fast typist doesn't re-filter and re-render the
  // list on every single keystroke.
  const [searchInput, setSearchInput] = useState('');
  const [searchText, setSearchText] = useState('');
  const debounceRef = useRef(null);

  const onChangeSearch = (text) => {
    setSearchInput(text);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => setSearchText(text), 300);
  };

  useEffect(() => () => { if (debounceRef.current) clearTimeout(debounceRef.current); }, []);

  const load = useCallback(async () => {
    if (!user) return;
    const list = await getPeopleOnCinewood(user.uid);
    setPeople(list);
    setLoading(false);

    // Presence + friend-status are both "nice to have" — fetched after the
    // list is already on screen instead of delaying it.
    getPresenceForUsers(list.map((p) => p.id)).then(setPresenceByUser).catch(() => {});
    Promise.all(list.map((p) => getFriendshipStatus(user.uid, p.id)))
      .then((statuses) => {
        setStatusByUser(Object.fromEntries(list.map((p, i) => [p.id, statuses[i]])));
      })
      .catch(() => {});
  }, [user]);

  useEffect(() => { load(); }, [load]);

  const handleAddFriend = async (targetId) => {
    Haptics.selectionAsync();
    setStatusByUser((s) => ({ ...s, [targetId]: 'outgoing' }));
    try {
      await sendFriendRequest({
        fromUid: user.uid,
        fromName: user.displayName || 'Someone',
        fromPhotoURL: user.photoURL || null,
        toUid: targetId,
      });
    } catch {
      setStatusByUser((s) => ({ ...s, [targetId]: 'none' }));
    }
  };

  const goToProfile = (person) => {
    navigation.navigate('PublicProfile', { userId: person.id, userName: person.name });
  };

  const filteredPeople = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return people;
    return people.filter((p) =>
      p.name?.toLowerCase().includes(q) || p.username?.toLowerCase().includes(q)
    );
  }, [people, searchText]);

  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 20, paddingBottom: 4 }}>
        <Compass size={16} color={colors.textSecondary} />
        <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, flex: 1 }}>
          Most active people on Cinewood, listed first.
        </Text>
      </View>

      <View
        style={{
          flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, borderWidth: 1,
          marginHorizontal: 20, marginBottom: 8, backgroundColor: colors.surface, borderColor: colors.border,
          paddingHorizontal: 14, paddingVertical: 10,
        }}
      >
        <Search size={18} color={colors.textSecondary} />
        <TextInput
          style={{ flex: 1, color: colors.text, ...TYPOGRAPHY.body }}
          placeholder="Search people…"
          placeholderTextColor={colors.textSecondary}
          value={searchInput}
          onChangeText={onChangeSearch}
        />
      </View>

      <FlatList
        data={filteredPeople}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ padding: 20, paddingTop: 8 }}
        removeClippedSubviews
        initialNumToRender={15}
        windowSize={7}
        ListEmptyComponent={
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, padding: 20, textAlign: 'center' }}>
            {searchText.trim() ? 'No matches.' : 'No one else on Cinewood yet.'}
          </Text>
        }
        renderItem={({ item }) => {
          const status = statusByUser[item.id] || 'none';
          return (
            <TouchableOpacity
              onPress={() => goToProfile(item)}
              style={{
                flexDirection: 'row', alignItems: 'center', gap: 12,
                paddingVertical: 12, borderBottomWidth: 1, borderColor: colors.border,
              }}
            >
              <Avatar uri={item.photoURL} name={item.name} colors={colors} online={isPresenceOnline(presenceByUser[item.id])} />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={{ ...TYPOGRAPHY.bodyBold, color: colors.text }}>
                  {item.name}
                </Text>
                {item.username && (
                  <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 1 }}>
                    @{item.username}
                  </Text>
                )}
              </View>

              {status === 'friends' && (
                <View style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
                  <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.textSecondary }}>Friends</Text>
                </View>
              )}
              {status === 'outgoing' && (
                <View style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
                  <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.textSecondary }}>Requested</Text>
                </View>
              )}
              {status === 'none' && (
                <TouchableOpacity
                  onPress={() => handleAddFriend(item.id)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: colors.primary }}
                >
                  <UserPlus size={13} color="#fff" />
                  <Text style={{ ...TYPOGRAPHY.captionBold, color: '#fff' }}>Add</Text>
                </TouchableOpacity>
              )}
              {status === 'incoming' && (
                <View style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
                  <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.textSecondary }}>Respond in Friends</Text>
                </View>
              )}
            </TouchableOpacity>
          );
        }}
      />
    </View>
  );
}
