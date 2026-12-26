import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  View, Text, TouchableOpacity, ActivityIndicator, RefreshControl, ScrollView,
  Modal, Dimensions, Pressable,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Sparkles, Download, CheckCircle2, ChevronDown, X } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { fetchLatestUpdate, isNewerVersion, openApkUrl } from '../services/updateService';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');
// Cap the inline preview to half the screen, a changelog longer than that
// used to just keep growing the card, pushing the actual "Download Update"
// button further and further down (or off the initial screen entirely) on
// a big release. Full text is always still reachable via "See more".
const COLLAPSED_MAX_HEIGHT = SCREEN_HEIGHT * 0.5;
const SHEET_MAX_HEIGHT = SCREEN_HEIGHT * 0.75;

// Full changelog in a bottom sheet the user can scroll ("slide") through,
// instead of it living inline and dominating the page.
function ChangelogSheet({ visible, text, onClose, colors }) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' }} onPress={onClose}>
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Pressable
            style={{
              maxHeight: SHEET_MAX_HEIGHT, backgroundColor: colors.surface,
              borderTopLeftRadius: 24, borderTopRightRadius: 24,
              paddingTop: 10, paddingBottom: 24,
            }}
          >
            <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, alignSelf: 'center', marginBottom: 12 }} />
            <View className="flex-row items-center justify-between" style={{ paddingHorizontal: 20, marginBottom: 10 }}>
              <Text style={{ fontSize: 16, fontFamily: 'Fredoka-SemiBold', color: colors.text }}>What's New</Text>
              <TouchableOpacity onPress={onClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <X size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <ScrollView
              style={{ paddingHorizontal: 20 }}
              contentContainerStyle={{ paddingBottom: 8 }}
              showsVerticalScrollIndicator
            >
              <Text style={{ ...TYPOGRAPHY.body, color: colors.text, lineHeight: 22 }}>{text}</Text>
            </ScrollView>
          </Pressable>
        </View>
      </Pressable>
    </Modal>
  );
}

export default function AppUpdatesScreen() {
  const colors = useThemeColors();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [update, setUpdate] = useState(null);
  const [changelogHeight, setChangelogHeight] = useState(0);
  const [sheetVisible, setSheetVisible] = useState(false);

  const load = useCallback(async () => {
    const data = await fetchLatestUpdate();
    setUpdate(data);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const onRefresh = () => { setRefreshing(true); load(); };
  const hasUpdate = isNewerVersion(update);
  // The Text still lays out at its true, unclipped height even though its
  // parent visually clips it (overflow: 'hidden'), so this tells us
  // whether the changelog actually overflows the 50%-screen preview,
  // without needing a second offscreen measurement pass.
  const isOverflowing = changelogHeight > COLLAPSED_MAX_HEIGHT;

  const openSheet = () => {
    Haptics.selectionAsync();
    setSheetVisible(true);
  };

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center" style={{ backgroundColor: colors.bg }}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: 16 }}
      refreshControl={<RefreshControl tintColor={colors.primary} refreshing={refreshing} onRefresh={onRefresh} />}
    >
      {hasUpdate ? (
        <View className="rounded-2xl border p-5" style={{ backgroundColor: colors.surface, borderColor: colors.surface }}>
          <View
            className="flex-row items-center gap-1 self-start rounded-full border px-2.5 py-1"
            style={{ backgroundColor: colors.bg, borderColor: `${colors.primary}4D` }}
          >
            <Sparkles size={14} color={colors.primary} />
            <Text style={{ color: colors.primary, ...TYPOGRAPHY.captionBold }}>New Version</Text>
          </View>
          <Text style={{ ...TYPOGRAPHY.headingXL, color: colors.text, marginTop: 8 }}>{update.latestVersion}</Text>
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 2 }}>Released {update.releaseDate}</Text>

          {!!update.changelog && (
            <View className="rounded-xl border p-3.5 mt-5" style={{ backgroundColor: colors.bg, borderColor: colors.separator }}>
              <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.textSecondary, marginBottom: 6 }}>
                WHAT'S NEW
              </Text>
              <View style={{ maxHeight: COLLAPSED_MAX_HEIGHT, overflow: 'hidden' }}>
                <Text
                  onLayout={(e) => setChangelogHeight(e.nativeEvent.layout.height)}
                  style={{ ...TYPOGRAPHY.body, color: colors.text, lineHeight: 21 }}
                >
                  {update.changelog}
                </Text>
                {isOverflowing && (
                  <LinearGradient
                    colors={['transparent', colors.bg]}
                    style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: 36 }}
                    pointerEvents="none"
                  />
                )}
              </View>
              {isOverflowing && (
                <TouchableOpacity
                  className="flex-row items-center self-start gap-1"
                  style={{ marginTop: 8 }}
                  onPress={openSheet}
                  activeOpacity={0.7}
                >
                  <Text style={{ color: colors.primary, ...TYPOGRAPHY.captionBold }}>See more</Text>
                  <ChevronDown size={14} color={colors.primary} />
                </TouchableOpacity>
              )}
            </View>
          )}

          <TouchableOpacity
            className="flex-row items-center justify-center gap-2 rounded-xl mt-5"
            style={{ backgroundColor: colors.primary, paddingVertical: 14 }}
            activeOpacity={0.85}
            onPress={() => openApkUrl(update.apkUrl)}
          >
            <Download size={18} color="#fff" />
            <Text style={{ color: '#fff', ...TYPOGRAPHY.bodyBold }}>Download Update</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View className="items-center justify-center" style={{ paddingVertical: 64 }}>
          <CheckCircle2 size={48} color={colors.success} />
          <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text, marginTop: 12, textAlign: 'center' }}>
            You're using the latest version
          </Text>
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 4, textAlign: 'center' }}>
            Pull to refresh to check again
          </Text>
        </View>
      )}

      <ChangelogSheet
        visible={sheetVisible}
        text={update?.changelog}
        onClose={() => setSheetVisible(false)}
        colors={colors}
      />
    </ScrollView>
  );
}
