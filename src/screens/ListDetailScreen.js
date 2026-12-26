import React, { useState, useCallback, useLayoutEffect } from 'react';
import {
  View, Text, FlatList, TouchableOpacity,
  ActivityIndicator, Alert, Share, StyleSheet,
} from 'react-native';
import { Image } from 'expo-image';
import { MorphSource, goDetail } from '../components/CardMorph';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Heart, Bookmark, Bell, Share2, Pencil, Plus, X,
  ChevronUp, ChevronDown, Film, Lock, Globe, Trash2, Check,
} from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useFocusEffect } from '@react-navigation/native';
import { useThemeColors } from '../theme/palette';
import { SPACING, RADIUS, shadow, TYPOGRAPHY } from '../theme/tokens';
import {
  getList, deleteList, removeItemFromList, reorderListItems,
  likeList, unlikeList, saveList, unsaveList, followList, unfollowList,
  getListEngagementForUser, reconcilePublicListCounts,
} from '../services/db';
import { buildListLink } from '../services/deepLinking';
import { auth } from '../services/firebase';

const COVER_HEIGHT = 220;

function EngagementButton({ icon: Icon, activeIcon: ActiveIcon, active, count, onPress, disabled, colors }) {
  const ShownIcon = active && ActiveIcon ? ActiveIcon : Icon;
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.7}
      style={[
        styles.engageBtn,
        { borderColor: active ? colors.primary : colors.border, backgroundColor: active ? `${colors.primary}1A` : colors.surface },
        disabled && { opacity: 0.4 },
      ]}
    >
      <ShownIcon size={16} color={active ? colors.primary : colors.textSecondary} fill={active ? colors.primary : 'transparent'} />
      <Text style={{ color: active ? colors.primary : colors.textSecondary, ...TYPOGRAPHY.captionBold }}>{count}</Text>
    </TouchableOpacity>
  );
}

function ItemRow({ item, index, editMode, onOpen, onRemove, onMoveUp, onMoveDown, isFirst, isLast, colors }) {
  return (
    <View style={[styles.row, { borderBottomColor: colors.border }]}>
      <Text style={[styles.rank, { color: colors.textSecondary }]}>{index + 1}</Text>
      <MorphSource
        style={{ flex: 1 }}
        box={{ x: 0, w: 42, h: 62, centerY: true }}
        radius={8}
        boxRadius={RADIUS.sm - 4}
        poster={item.thumbnailUrl}
      >
      {(open) => (
      <TouchableOpacity activeOpacity={0.85} onPress={() => onOpen(item, open)} style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.md }}>
        {item.thumbnailUrl ? (
          <Image source={{ uri: item.thumbnailUrl }} style={[styles.poster, { backgroundColor: colors.surface }]} contentFit="cover" transition={150} cachePolicy="memory-disk" />
        ) : (
          <View style={[styles.poster, styles.posterPlaceholder, { backgroundColor: colors.surface }]}>
            <Film size={18} color={colors.textSecondary} />
          </View>
        )}
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, ...TYPOGRAPHY.bodySmallBold }} numberOfLines={2}>{item.name}</Text>
          <Text style={{ color: colors.textSecondary, fontSize: 12, marginTop: 2, fontFamily: 'Nunito' }}>
            {item.mediaType === 'tv' ? 'TV' : 'Movie'}{item.year ? ` · ${item.year}` : ''}
          </Text>
        </View>
      </TouchableOpacity>
      )}
      </MorphSource>
      {editMode && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          <TouchableOpacity disabled={isFirst} onPress={onMoveUp} style={styles.editIcon}>
            <ChevronUp size={18} color={isFirst ? colors.border : colors.textSecondary} />
          </TouchableOpacity>
          <TouchableOpacity disabled={isLast} onPress={onMoveDown} style={styles.editIcon}>
            <ChevronDown size={18} color={isLast ? colors.border : colors.textSecondary} />
          </TouchableOpacity>
          <TouchableOpacity onPress={onRemove} style={styles.editIcon}>
            <X size={18} color={colors.lost} />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

export default function ListDetailScreen({ route, navigation }) {
  const colors = useThemeColors();
  const { listId } = route.params || {};
  const [list, setList] = useState(null);
  const [loading, setLoading] = useState(true);
  const [editMode, setEditMode] = useState(false);
  const [engagement, setEngagement] = useState({ liked: false, saved: false, following: false });
  const [engagementBusy, setEngagementBusy] = useState(false);

  const uid = auth.currentUser?.uid;
  const isOwner = !!list && list.ownerId === uid;

  const load = useCallback(async () => {
    if (!listId) return;
    const l = await getList(listId).catch(() => null);
    setList(l);
    setLoading(false);
    if (l && uid) {
      getListEngagementForUser(listId, uid).then(setEngagement).catch(() => {});
    }
    // Self-heals likeCount/saveCount/followerCount drift, same trigger
    // pattern as reconcileFriendCount on Profile — fires on view, gated
    // to once/day per list internally, so this is a no-op most of the
    // time. Only the list's own owner reconciles it (matches
    // reconcileFriendCount's precedent — you self-heal your own data, not
    // someone else's), which also matches the tightened Firestore rule:
    // non-owners can only nudge a counter by exactly ±1 per write (a
    // single like/save/follow), while the owner keeps full update rights
    // on their own list doc — a correction that's off by more than 1, or
    // touches multiple counters at once, only a non-owner write would run
    // into that restriction.
    if (l?.isPublic && l.ownerId === uid) reconcilePublicListCounts(listId).catch(() => {});
  }, [listId, uid]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const handleShare = async () => {
    if (!list) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await Share.share({
        message: `Check out "${list.title}" on Cinewood: ${buildListLink(list.id)}`,
      });
    } catch {
      // user cancelled — nothing to do
    }
  };

  useLayoutEffect(() => {
    navigation.setOptions({
      title: '',
      headerRight: () => (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.base }}>
          <TouchableOpacity onPress={handleShare}>
            <Share2 size={20} color={colors.text} />
          </TouchableOpacity>
          {isOwner && (
            <TouchableOpacity onPress={() => { Haptics.selectionAsync(); setEditMode((e) => !e); }}>
              {editMode ? <Check size={22} color={colors.primary} /> : <Pencil size={20} color={colors.text} />}
            </TouchableOpacity>
          )}
        </View>
      ),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation, isOwner, editMode, list?.title, colors]);

  const openItem = (item, open) => goDetail(open, navigation, item.contentId);

  const removeItem = (item) => {
    Alert.alert('Remove title', `Remove "${item.name}" from this list?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove', style: 'destructive', onPress: async () => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          const nextItems = list.items.filter((i) => i.contentId !== item.contentId);
          setList((prev) => ({ ...prev, items: nextItems, itemCount: nextItems.length }));
          await removeItemFromList(listId, item.contentId).catch(() => load());
        },
      },
    ]);
  };

  const moveItem = async (index, direction) => {
    const nextItems = [...list.items];
    const swapWith = index + direction;
    if (swapWith < 0 || swapWith >= nextItems.length) return;
    [nextItems[index], nextItems[swapWith]] = [nextItems[swapWith], nextItems[index]];
    setList((prev) => ({ ...prev, items: nextItems }));
    Haptics.selectionAsync();
    await reorderListItems(listId, nextItems).catch(() => load());
  };

  const toggleEngagement = async (kind) => {
    if (!uid || engagementBusy) return;
    setEngagementBusy(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const isOn = engagement[kind];
    const countField = { liked: 'likeCount', saved: 'saveCount', following: 'followerCount' }[kind];
    const actions = {
      liked: [likeList, unlikeList],
      saved: [saveList, unsaveList],
      following: [followList, unfollowList],
    };
    setEngagement((prev) => ({ ...prev, [kind]: !isOn }));
    setList((prev) => ({ ...prev, [countField]: (prev[countField] || 0) + (isOn ? -1 : 1) }));
    try {
      const [on, off] = actions[kind];
      await (isOn ? off : on)(listId, uid);
    } catch {
      setEngagement((prev) => ({ ...prev, [kind]: isOn }));
      setList((prev) => ({ ...prev, [countField]: (prev[countField] || 0) + (isOn ? 1 : -1) }));
    } finally {
      setEngagementBusy(false);
    }
  };

  const confirmDeleteList = () => {
    Alert.alert('Delete this list?', 'This can\'t be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive', onPress: async () => {
          await deleteList(listId).catch(() => {});
          navigation.goBack();
        },
      },
    ]);
  };

  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (!list) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: SPACING.lg }}>
        <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.bodySmall, textAlign: 'center' }}>
          This list isn't available anymore.
        </Text>
      </View>
    );
  }

  const cover = list.coverUrl || list.items?.[0]?.thumbnailUrl || null;

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: colors.bg }}
      data={list.items || []}
      keyExtractor={(item) => item.contentId}
      ListHeaderComponent={
        <View>
          <View style={{ height: COVER_HEIGHT, backgroundColor: colors.surface }}>
            {cover ? (
              <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} cachePolicy="memory-disk" />
            ) : (
              <LinearGradient colors={[colors.primary, colors.secondary]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
            )}
            <LinearGradient colors={['transparent', 'rgba(0,0,0,0.85)']} style={StyleSheet.absoluteFill} />
            <View style={styles.coverContent}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                {list.isPublic ? <Globe size={12} color="#fff" /> : <Lock size={12} color="#fff" />}
                <Text style={{ color: '#fff', opacity: 0.85, ...TYPOGRAPHY.overline, letterSpacing: 0.5 }}>
                  {list.isPublic ? 'PUBLIC LIST' : 'PRIVATE LIST'}
                </Text>
              </View>
              <Text style={{ color: '#fff', fontFamily: 'Nunito-Bold', fontSize: 26, lineHeight: 31, letterSpacing: -0.3 }} numberOfLines={2}>{list.title}</Text>
            </View>
          </View>

          <View style={{ padding: SPACING.base }}>
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => navigation.navigate('PublicProfile', { userId: list.ownerId, userName: list.ownerName })}
              style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm }}
            >
              {list.ownerPhotoURL ? (
                <Image source={{ uri: list.ownerPhotoURL }} style={{ width: 26, height: 26, borderRadius: 13 }} />
              ) : (
                <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: '#fff', ...TYPOGRAPHY.captionBold }}>{(list.ownerName || '?')[0]?.toUpperCase()}</Text>
                </View>
              )}
              <Text style={{ color: colors.text, ...TYPOGRAPHY.captionBold }}>{list.ownerName}</Text>
              <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption }}>
                · {list.itemCount || 0} title{list.itemCount === 1 ? '' : 's'}
              </Text>
            </TouchableOpacity>

            {!!list.description && (
              <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.bodySmall, marginTop: 10, lineHeight: 20 }}>
                {list.description}
              </Text>
            )}

            {list.isPublic && (
              <View style={{ flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.md }}>
                <EngagementButton icon={Heart} activeIcon={Heart} active={engagement.liked} count={list.likeCount || 0} onPress={() => toggleEngagement('liked')} disabled={engagementBusy} colors={colors} />
                <EngagementButton icon={Bookmark} activeIcon={Bookmark} active={engagement.saved} count={list.saveCount || 0} onPress={() => toggleEngagement('saved')} disabled={engagementBusy} colors={colors} />
                {!isOwner && (
                  <EngagementButton icon={Bell} activeIcon={Bell} active={engagement.following} count={list.followerCount || 0} onPress={() => toggleEngagement('following')} disabled={engagementBusy} colors={colors} />
                )}
              </View>
            )}

            {editMode && (
              <View style={{ flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.md }}>
                <TouchableOpacity
                  onPress={() => navigation.navigate('CreateList', { list })}
                  style={[styles.editActionBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
                >
                  <Pencil size={14} color={colors.text} />
                  <Text style={{ color: colors.text, ...TYPOGRAPHY.captionBold }}>Edit details</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={confirmDeleteList} style={[styles.editActionBtn, { borderColor: colors.lost, backgroundColor: `${colors.lost}14` }]}>
                  <Trash2 size={14} color={colors.lost} />
                  <Text style={{ color: colors.lost, ...TYPOGRAPHY.captionBold }}>Delete list</Text>
                </TouchableOpacity>
              </View>
            )}

            {editMode && (
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => navigation.navigate('AddToList', { listId, existingTmdbIds: (list.items || []).map((i) => i.tmdbId).filter(Boolean) })}
                style={[styles.addBtn, { borderColor: colors.primary }]}
              >
                <Plus size={16} color={colors.primary} />
                <Text style={{ color: colors.primary, fontFamily: 'Nunito-Bold', fontSize: 13.5 }}>Add titles</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      }
      contentContainerStyle={{ paddingBottom: 40 }}
      ListEmptyComponent={
        <View style={{ alignItems: 'center', paddingTop: SPACING.xl, paddingHorizontal: SPACING.lg }}>
          <Film size={36} color={colors.textSecondary} />
          <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.bodySmall, marginTop: SPACING.md, textAlign: 'center' }}>
            {isOwner ? 'Nothing here yet — add your first title.' : 'This list is empty.'}
          </Text>
        </View>
      }
      renderItem={({ item, index }) => (
        <ItemRow
          item={item}
          index={index}
          editMode={editMode}
          onOpen={openItem}
          onRemove={() => removeItem(item)}
          onMoveUp={() => moveItem(index, -1)}
          onMoveDown={() => moveItem(index, 1)}
          isFirst={index === 0}
          isLast={index === (list.items?.length || 0) - 1}
          colors={colors}
        />
      )}
    />
  );
}

const styles = StyleSheet.create({
  coverContent: { flex: 1, justifyContent: 'flex-end', padding: SPACING.base },
  engageBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    borderWidth: 1, borderRadius: RADIUS.pill, paddingHorizontal: 14, paddingVertical: SPACING.sm,
  },
  editActionBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    borderWidth: 1, borderRadius: RADIUS.pill, paddingHorizontal: 14, paddingVertical: SPACING.sm,
  },
  addBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    borderWidth: 1.5, borderStyle: 'dashed', borderRadius: RADIUS.sm, paddingVertical: SPACING.md, marginTop: SPACING.md,
  },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.xs,
    paddingHorizontal: SPACING.base, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rank: { width: 26, ...TYPOGRAPHY.titleSmall, textAlign: 'center' },
  poster: { width: 42, height: 62, borderRadius: RADIUS.sm - 4 },
  posterPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  editIcon: { padding: 6 },
});
