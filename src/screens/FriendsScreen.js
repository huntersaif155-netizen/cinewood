import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, FlatList, TouchableOpacity, ActivityIndicator, Alert } from 'react-native';
import { Image } from 'expo-image';
import { Search, ChevronRight, Compass } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { shadow, TYPOGRAPHY } from '../theme/tokens';
import { auth } from '../services/firebase';
import Buttercup from '../components/Buttercup';
import {
  searchUsersByUsername,
  sendFriendRequest,
  getIncomingFriendRequests,
  respondToFriendRequest,
  getFriends,
  getFriendshipStatus,
  getPresenceForUsers,
} from '../services/db';
import { isPresenceOnline } from '../services/presence';

function Avatar({ uri, name, size = 44, colors, online = false }) {
  const dotSize = Math.max(10, Math.round(size * 0.28));
  return (
    <View style={{ width: size, height: size }}>
      {uri ? (
        <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2 }} contentFit="cover" transition={150} cachePolicy="memory-disk" />
      ) : (
        <View
          className="items-center justify-center"
          style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.primary }}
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

// Splits `name` around the first match of `query` (case-insensitive) so the
// matched part can be bolded — Instagram-style typeahead highlighting.
function HighlightedName({ name, query, style, matchStyle }) {
  if (!query.trim()) return <Text style={style} numberOfLines={1}>{name}</Text>;
  const lower = name.toLowerCase();
  const q = query.trim().toLowerCase();
  const idx = lower.indexOf(q);
  if (idx === -1) return <Text style={style} numberOfLines={1}>{name}</Text>;
  return (
    <Text style={style} numberOfLines={1}>
      {name.slice(0, idx)}
      <Text style={matchStyle}>{name.slice(idx, idx + q.length)}</Text>
      {name.slice(idx + q.length)}
    </Text>
  );
}

export default function FriendsScreen({ navigation }) {
  const colors = useThemeColors();
  const user = auth.currentUser;
  const [searchText, setSearchText] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [statusByUser, setStatusByUser] = useState({});
  const [incoming, setIncoming] = useState([]);
  const [friends, setFriends] = useState([]);
  const [presenceByUser, setPresenceByUser] = useState({});
  const [loading, setLoading] = useState(true);
  const debounceRef = useRef(null);

  const load = useCallback(async () => {
    if (!user) return;
    const [inc, fr] = await Promise.all([
      getIncomingFriendRequests(user.uid),
      getFriends(user.uid),
    ]);
    setIncoming(inc);
    setFriends(fr);
    setLoading(false);
    // Presence is fetched after the list renders — it's a "nice to have"
    // dot, not something worth delaying the whole screen for.
    getPresenceForUsers(fr.map((f) => f.id)).then(setPresenceByUser).catch(() => {});
  }, [user]);

  useEffect(() => { load(); }, [load]);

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
        const results = await searchUsersByUsername(text, user?.uid);
        setSearchResults(results);
        const statuses = await Promise.all(
          results.map((u) => getFriendshipStatus(user.uid, u.id))
        );
        const map = {};
        results.forEach((u, i) => { map[u.id] = statuses[i]; });
        setStatusByUser((prev) => ({ ...prev, ...map }));
      } catch (err) {
        Alert.alert('Search failed', err.message);
      } finally {
        setSearching(false);
      }
    }, 300);
  };

  const handleAdd = async (target) => {
    Haptics.selectionAsync();
    setStatusByUser((prev) => ({ ...prev, [target.id]: 'outgoing' }));
    try {
      await sendFriendRequest({
        fromUid: user.uid,
        fromName: user.displayName || 'Someone',
        fromPhotoURL: user.photoURL || null,
        toUid: target.id,
      });
    } catch (err) {
      setStatusByUser((prev) => ({ ...prev, [target.id]: 'none' }));
      Alert.alert('Couldn\u2019t send request', err.message);
    }
  };

  const handleRespond = async (request, accept) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setIncoming((prev) => prev.filter((r) => r.id !== request.id));
    try {
      await respondToFriendRequest(request.id, accept);
      if (accept) load();
    } catch (err) {
      Alert.alert('Something went wrong', err.message);
      load();
    }
  };

  const goToProfile = (u, name) => {
    navigation.navigate('PublicProfile', { userId: u.id ?? u, userName: name });
  };

  const pillAccent = { backgroundColor: colors.primary, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 };
  const pillMuted = { backgroundColor: colors.surface, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: colors.border };

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center" style={{ backgroundColor: colors.bg }}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <View className="flex-1" style={{ backgroundColor: colors.bg }}>
      <View
        className="flex-row items-center gap-2.5 rounded-xl border"
        style={[
          { margin: 20, marginBottom: 8, backgroundColor: colors.surface, borderColor: colors.border, paddingHorizontal: 14, paddingVertical: 10 },
          shadow(colors, 'subtle'),
        ]}
      >
        <Search size={18} color={colors.textSecondary} />
        <TextInput
          style={{ flex: 1, color: colors.text, ...TYPOGRAPHY.body }}
          placeholder="Search by username…"
          placeholderTextColor={colors.textSecondary}
          value={searchText}
          onChangeText={runSearch}
        />
        {searching && <ActivityIndicator size="small" color={colors.primary} />}
      </View>

      <TouchableOpacity
        onPress={() => { Haptics.selectionAsync(); navigation.navigate('PeopleOnCinewood'); }}
        className="flex-row items-center gap-2 rounded-xl border"
        style={{ marginHorizontal: 20, marginBottom: 12, backgroundColor: colors.surface, borderColor: colors.border, paddingHorizontal: 14, paddingVertical: 10 }}
      >
        <Compass size={18} color={colors.primary} />
        <Text style={{ flex: 1, ...TYPOGRAPHY.bodySmallBold, color: colors.text }}>People on Cinewood</Text>
        <ChevronRight size={16} color={colors.textSecondary} />
      </TouchableOpacity>

      <FlatList
        data={searchText.trim() ? [] : incoming}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={
          searchText.trim() ? (
            <View>
              {searchResults.length === 0 && !searching && (
                <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, padding: 20 }}>No people found.</Text>
              )}
              {searchResults.map((u) => {
                const status = statusByUser[u.id] || 'none';
                return (
                  <TouchableOpacity
                    key={u.id}
                    className="flex-row items-center border-b"
                    style={{ paddingHorizontal: 20, paddingVertical: 10, borderColor: colors.border }}
                    onPress={() => goToProfile(u, u.name)}
                  >
                    <Avatar uri={u.photoURL} name={u.name} colors={colors} />
                    <View style={{ flex: 1, marginLeft: 12 }}>
                      <Text numberOfLines={1} style={{ ...TYPOGRAPHY.titleSmall, color: colors.text }}>
                        {u.name}
                      </Text>
                      {u.username && (
                        <HighlightedName
                          name={`@${u.username}`}
                          query={`@${searchText.trim()}`}
                          style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 1 }}
                          matchStyle={{ color: colors.primary, fontFamily: 'Nunito-Bold' }}
                        />
                      )}
                    </View>
                    {status === 'friends' ? (
                      <View style={pillMuted}><Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.captionBold }}>Friends</Text></View>
                    ) : status === 'outgoing' ? (
                      <View style={pillMuted}><Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.captionBold }}>Requested</Text></View>
                    ) : status === 'incoming' ? (
                      <View style={pillMuted}><Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.captionBold }}>Respond below</Text></View>
                    ) : (
                      <TouchableOpacity style={pillAccent} onPress={() => handleAdd(u)}>
                        <Text style={{ color: '#fff', ...TYPOGRAPHY.captionBold }}>Add</Text>
                      </TouchableOpacity>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : (
            <View>
              {incoming.length > 0 && (
                <Text style={{ color: colors.text, ...TYPOGRAPHY.titleSmall, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8 }}>
                  Friend requests
                </Text>
              )}
            </View>
          )
        }
        renderItem={({ item }) => (
          <View
            className="flex-row items-center border-b"
            style={{ paddingHorizontal: 20, paddingVertical: 10, borderColor: colors.border }}
          >
            <Avatar uri={item.fromPhotoURL} name={item.fromName} colors={colors} />
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={{ ...TYPOGRAPHY.titleSmall, color: colors.text }} numberOfLines={1}>{item.fromName}</Text>
              <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>wants to be friends</Text>
            </View>
            <TouchableOpacity style={pillMuted} onPress={() => handleRespond(item, false)}>
              <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.captionBold }}>Decline</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[pillAccent, { marginLeft: 6 }]} onPress={() => handleRespond(item, true)}>
              <Text style={{ color: '#fff', ...TYPOGRAPHY.captionBold }}>Accept</Text>
            </TouchableOpacity>
          </View>
        )}
        ListFooterComponent={
          !searchText.trim() ? (
            <View>
              <Text style={{ color: colors.text, ...TYPOGRAPHY.titleSmall, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8 }}>
                Your friends ({friends.length})
              </Text>
              {friends.length === 0 ? (
                <View style={{ alignItems: 'center', paddingBottom: 32, paddingTop: 8 }}>
                  <Buttercup size={64} pose="sleepy" />
                  <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 8 }}>
                    No friends yet — search above to find people.
                  </Text>
                </View>
              ) : (
                friends.map((f) => (
                  <TouchableOpacity
                    key={f.id}
                    className="flex-row items-center border-b"
                    style={{ paddingHorizontal: 20, paddingVertical: 10, borderColor: colors.border }}
                    onPress={() => goToProfile(f, f.name)}
                  >
                    <Avatar uri={f.photoURL} name={f.name} colors={colors} online={isPresenceOnline(presenceByUser[f.id])} />
                    <View style={{ flex: 1, marginLeft: 12 }}>
                      <Text style={{ ...TYPOGRAPHY.titleSmall, color: colors.text }} numberOfLines={1}>{f.name}</Text>
                    </View>
                    <ChevronRight size={18} color={colors.textSecondary} />
                  </TouchableOpacity>
                ))
              )}
            </View>
          ) : null
        }
        contentContainerStyle={{ paddingBottom: 32 }}
        removeClippedSubviews
        initialNumToRender={15}
        windowSize={7}
      />
    </View>
  );
}
