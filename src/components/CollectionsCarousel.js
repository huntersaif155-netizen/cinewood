import { tabSwipeGuardProps } from '../services/tabSwipeLock';
import React, { useState, useEffect } from 'react';
import { View, Text, FlatList, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { Heart, Bookmark, Bell, ListMusic, ChevronRight } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { RADIUS, shadow, TYPOGRAPHY } from '../theme/tokens';
import { getPublicLists } from '../services/db';

const CARD_WIDTH = 130;
const CARD_GAP = 12;
const PREVIEW_COUNT = 20;

function coverFor(list) {
  return list.coverUrl || list.items?.[0]?.thumbnailUrl || null;
}

function CountStat({ icon: Icon, count, colors }) {
  if (!count) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
      <Icon size={10} color={colors.textSecondary} />
      <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.tiny }}>{count}</Text>
    </View>
  );
}

function CollectionCard({ list, onPress, colors }) {
  const cover = coverFor(list);
  return (
    <TouchableOpacity
      style={{ width: CARD_WIDTH }}
      activeOpacity={0.85}
      onPress={() => { Haptics.selectionAsync(); onPress(list); }}
    >
      <View style={[{ width: CARD_WIDTH, height: CARD_WIDTH * 1.4, borderRadius: RADIUS.md, overflow: 'hidden', backgroundColor: colors.surface }, shadow(colors, 'subtle')]}>
        {cover ? (
          <Image source={{ uri: cover }} style={{ flex: 1 }} contentFit="cover" transition={150} cachePolicy="memory-disk" />
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <ListMusic size={24} color={colors.textSecondary} />
          </View>
        )}
      </View>
      <Text style={{ color: colors.text, ...TYPOGRAPHY.captionBold, marginTop: 6 }} numberOfLines={2}>{list.title}</Text>
      <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.micro, marginTop: 1 }} numberOfLines={1}>{list.ownerName}</Text>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 3 }}>
        <CountStat icon={Heart} count={list.likeCount} colors={colors} />
        <CountStat icon={Bookmark} count={list.saveCount} colors={colors} />
        <CountStat icon={Bell} count={list.followerCount} colors={colors} />
      </View>
    </TouchableOpacity>
  );
}

function SeeMoreCard({ onPress, colors }) {
  return (
    <TouchableOpacity
      style={{ width: CARD_WIDTH, height: CARD_WIDTH * 1.4, borderRadius: RADIUS.md, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.primary, alignItems: 'center', justifyContent: 'center', gap: 6 }}
      activeOpacity={0.8}
      onPress={() => { Haptics.selectionAsync(); onPress(); }}
    >
      <View style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: `${colors.primary}1F` }}>
        <ChevronRight size={18} color={colors.primary} />
      </View>
      <Text style={{ color: colors.primary, ...TYPOGRAPHY.captionBold, textAlign: 'center', paddingHorizontal: 8 }}>See more</Text>
    </TouchableOpacity>
  );
}

// Sits under the "Trending" row on Explore, one of Collections' three
// entry points, alongside the Discover tab it links out to and the
// browse-from-a-list-page flows. Renders nothing at all (not even a
// header) when there are no public lists yet, rather than showing an
// empty carousel with nowhere to go, matches how the rest of Explore
// only ever shows sections that actually have something in them.
export default function CollectionsCarousel({ navigation }) {
  const colors = useThemeColors();
  const [lists, setLists] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    getPublicLists({ pageSize: PREVIEW_COUNT })
      .then(({ lists: result }) => { if (!cancelled) setLists(result); })
      .catch(() => { if (!cancelled) setLists([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const openList = (list) => navigation.navigate('ListDetail', { listId: list.id });
  const seeMore = () => navigation.navigate('Collections');

  if (!loading && lists.length === 0) return null;

  return (
    <View style={{ marginTop: 24, paddingHorizontal: 16 }}>
      <View className="flex-row justify-between items-center">
        <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text }}>Collections</Text>
        <TouchableOpacity onPress={seeMore}>
          <Text style={{ color: colors.primary, ...TYPOGRAPHY.captionBold }}>See All</Text>
        </TouchableOpacity>
      </View>

      <View style={{ marginTop: 8 }}>
        {loading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: 16 }} />
        ) : (
          <FlatList
            horizontal
            {...tabSwipeGuardProps}
            data={lists}
            keyExtractor={(l) => l.id}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: CARD_GAP }}
            renderItem={({ item }) => <CollectionCard list={item} onPress={openList} colors={colors} />}
            ListFooterComponent={<SeeMoreCard onPress={seeMore} colors={colors} />}
          />
        )}
      </View>
    </View>
  );
}
