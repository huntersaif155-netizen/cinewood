import React, { useState, useLayoutEffect } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, Switch, Alert, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { X, Check, Globe, Lock } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { SPACING, RADIUS, TYPOGRAPHY } from '../theme/tokens';
import { createList, updateListMeta, getUserProfile } from '../services/db';
import { auth } from '../services/firebase';

const TITLE_MAX = 60;
const DESC_MAX = 200;

// Same screen handles both flows: route.params.list present = editing that
// list's title/description/visibility/cover; absent = creating a brand new
// one. Item add/remove/reorder lives on ListDetailScreen, not here — this
// is purely the list's "cover sheet" metadata.
export default function CreateListModal({ navigation, route }) {
  const colors = useThemeColors();
  const editingList = route.params?.list || null;
  const isEditing = !!editingList;

  const [title, setTitle] = useState(editingList?.title || '');
  const [description, setDescription] = useState(editingList?.description || '');
  const [isPublic, setIsPublic] = useState(editingList?.isPublic || false);
  const [coverUrl, setCoverUrl] = useState(editingList?.coverUrl ?? null);
  const [saving, setSaving] = useState(false);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: isEditing ? 'Edit list' : 'New list',
      headerLeft: () => (
        <TouchableOpacity onPress={() => navigation.goBack()} style={{ padding: 6, marginLeft: -6 }}>
          <X size={22} color={colors.text} />
        </TouchableOpacity>
      ),
    });
  }, [navigation, isEditing, colors]);

  const save = async () => {
    if (!title.trim()) {
      Alert.alert('Give it a name', 'Every list needs a title.');
      return;
    }
    setSaving(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      if (isEditing) {
        await updateListMeta(editingList.id, { title, description, isPublic, coverUrl });
        navigation.goBack();
      } else {
        const uid = auth.currentUser?.uid;
        const profile = await getUserProfile(uid).catch(() => null);
        const listId = await createList(uid, {
          title,
          description,
          isPublic,
          ownerName: profile?.name || auth.currentUser?.displayName || 'Someone',
          ownerPhotoURL: profile?.photoURL || auth.currentUser?.photoURL || null,
        });
        navigation.replace('ListDetail', { listId });
      }
    } catch (err) {
      Alert.alert('Something went wrong', err.message);
    } finally {
      setSaving(false);
    }
  };

  const posterChoices = (editingList?.items || []).filter((i) => i.thumbnailUrl).slice(0, 12);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ padding: SPACING.base, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.captionBold, marginBottom: 6 }}>TITLE</Text>
        <TextInput
          value={title}
          onChangeText={(t) => setTitle(t.slice(0, TITLE_MAX))}
          placeholder="e.g. Best Villains"
          placeholderTextColor={colors.textSecondary}
          style={{
            backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: RADIUS.sm,
            paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, fontFamily: 'Nunito-Bold', color: colors.text,
          }}
        />
        <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.micro, marginTop: 4, textAlign: 'right' }}>{title.length}/{TITLE_MAX}</Text>

        <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.captionBold, marginTop: SPACING.base, marginBottom: 6 }}>DESCRIPTION</Text>
        <TextInput
          value={description}
          onChangeText={(t) => setDescription(t.slice(0, DESC_MAX))}
          placeholder="What's this list about?"
          placeholderTextColor={colors.textSecondary}
          multiline
          numberOfLines={3}
          style={{
            backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: RADIUS.sm,
            paddingHorizontal: 14, paddingVertical: 12, ...TYPOGRAPHY.bodySmall, color: colors.text,
            minHeight: 80, textAlignVertical: 'top',
          }}
        />
        <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.micro, marginTop: 4, textAlign: 'right' }}>{description.length}/{DESC_MAX}</Text>

        {posterChoices.length > 0 && (
          <>
            <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.captionBold, marginTop: SPACING.base, marginBottom: 8 }}>COVER</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
              <TouchableOpacity
                onPress={() => { Haptics.selectionAsync(); setCoverUrl(null); }}
                style={{
                  width: 64, height: 96, borderRadius: RADIUS.sm, backgroundColor: colors.surface,
                  alignItems: 'center', justifyContent: 'center', borderWidth: 2,
                  borderColor: coverUrl == null ? colors.primary : colors.border,
                }}
              >
                <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.tiny, textAlign: 'center' }}>Auto</Text>
                {coverUrl == null && <Check size={14} color={colors.primary} style={{ marginTop: 4 }} />}
              </TouchableOpacity>
              {posterChoices.map((item) => (
                <TouchableOpacity
                  key={item.contentId}
                  onPress={() => { Haptics.selectionAsync(); setCoverUrl(item.thumbnailUrl); }}
                  style={{ borderRadius: RADIUS.sm, overflow: 'hidden', borderWidth: 2, borderColor: coverUrl === item.thumbnailUrl ? colors.primary : 'transparent' }}
                >
                  <Image source={{ uri: item.thumbnailUrl }} style={{ width: 64, height: 96 }} contentFit="cover" cachePolicy="memory-disk" />
                  {coverUrl === item.thumbnailUrl && (
                    <View style={{ position: 'absolute', top: 4, right: 4, backgroundColor: colors.primary, borderRadius: 999, padding: 2 }}>
                      <Check size={10} color="#fff" />
                    </View>
                  )}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </>
        )}

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: SPACING.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: RADIUS.sm, padding: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
            {isPublic ? <Globe size={18} color={colors.primary} /> : <Lock size={18} color={colors.textSecondary} />}
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, ...TYPOGRAPHY.bodySmallBold }}>{isPublic ? 'Public' : 'Private'}</Text>
              <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, marginTop: 1 }}>
                {isPublic ? 'Anyone can find, like, and follow this list' : 'Only you can see this list'}
              </Text>
            </View>
          </View>
          <Switch
            value={isPublic}
            onValueChange={(v) => { Haptics.selectionAsync(); setIsPublic(v); }}
            trackColor={{ false: colors.border, true: colors.primary }}
            thumbColor="#fff"
          />
        </View>

        <TouchableOpacity
          activeOpacity={0.85}
          disabled={saving}
          onPress={save}
          style={{ backgroundColor: colors.primary, borderRadius: RADIUS.pill, paddingVertical: 14, alignItems: 'center', marginTop: SPACING.xl }}
        >
          {saving ? <ActivityIndicator color="#fff" /> : (
            <Text style={{ color: '#fff', ...TYPOGRAPHY.bodyBold }}>{isEditing ? 'Save changes' : 'Create list'}</Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}
