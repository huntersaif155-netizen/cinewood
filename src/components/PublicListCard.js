import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Image } from 'expo-image';
import { Heart, Bookmark, Bell, ListMusic } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { SPACING, RADIUS, shadow, TYPOGRAPHY } from '../theme/tokens';

function coverFor(list) {
  return list.coverUrl || list.items?.[0]?.thumbnailUrl || null;
}

function CountStat({ icon: Icon, count, colors }) {
  if (!count) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
      <Icon size={11} color={colors.textSecondary} />
      <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.overline }}>{count}</Text>
    </View>
  );
}

// Deliberately restrained — a cover, a title, who made it, and quiet counts.
// No like/save buttons live on the card itself (that stays on ListDetail,
// where engaging is a deliberate act, not a thumb-scroll reflex) — the
// point is to make browsing feel like flipping through curated shelves,
// not scrolling a feed.
export default function PublicListCard({ list, width, onPress }) {
  const colors = useThemeColors();
  const cover = coverFor(list);

  return (
    <TouchableOpacity
      style={{ width }}
      activeOpacity={0.85}
      onPress={() => { Haptics.selectionAsync(); onPress(list); }}
    >
      <View style={[{ width, height: width * 1.1, borderRadius: RADIUS.md, overflow: 'hidden', backgroundColor: colors.surface }, shadow(colors, 'subtle')]}>
        {cover ? (
          <Image source={{ uri: cover }} style={{ flex: 1 }} contentFit="cover" transition={150} cachePolicy="memory-disk" />
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <ListMusic size={26} color={colors.textSecondary} />
          </View>
        )}
      </View>

      <Text style={{ color: colors.text, fontSize: 13.5, fontFamily: 'Nunito-Bold', marginTop: 8 }} numberOfLines={2}>
        {list.title}
      </Text>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 }}>
        {list.ownerPhotoURL ? (
          <Image source={{ uri: list.ownerPhotoURL }} style={{ width: 16, height: 16, borderRadius: 8 }} />
        ) : (
          <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: '#fff', fontSize: 9, fontFamily: 'Nunito-Bold' }}>{(list.ownerName || '?')[0]?.toUpperCase()}</Text>
          </View>
        )}
        <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.micro, flex: 1 }} numberOfLines={1}>
          {list.ownerName}
        </Text>
      </View>

      <View style={{ flexDirection: 'row', gap: 10, marginTop: 5 }}>
        <CountStat icon={Heart} count={list.likeCount} colors={colors} />
        <CountStat icon={Bookmark} count={list.saveCount} colors={colors} />
        <CountStat icon={Bell} count={list.followerCount} colors={colors} />
        <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.micro }}>
          {list.itemCount || 0} title{list.itemCount === 1 ? '' : 's'}
        </Text>
      </View>
    </TouchableOpacity>
  );
}
