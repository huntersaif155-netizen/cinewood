import { tabSwipeGuardProps } from '../services/tabSwipeLock';
import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { View, Text, ScrollView, TouchableOpacity, FlatList, Dimensions } from 'react-native';
import { Trophy, Flame } from 'lucide-react-native';
import { auth } from '../services/firebase';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { getBadgeShelfData, setFeaturedBadges, getImportJobStatus, markImportSummaryShown } from '../services/badges';
import { MAX_FEATURED_BADGES, computeXP, computeLevelInfo } from '../data/badges';
import BadgeMedallion from '../components/BadgeMedallion';
import BadgeDetailSheet from '../components/BadgeDetailSheet';
import BadgeShareModal from '../components/BadgeShareModal';
import BadgesScreenSkeleton from '../components/BadgesScreenSkeleton';
import ImportBadgeWaitingState from '../components/ImportBadgeWaitingState';
import ImportBadgeSummaryModal from '../components/ImportBadgeSummaryModal';
import * as Haptics from 'expo-haptics';

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'almost', label: 'Almost' },
  { key: 'visible', label: 'Visible' },
  { key: 'hidden', label: 'Hidden' },
  { key: 'milestone', label: 'Milestones' },
  { key: 'social', label: 'Social' },
  { key: 'special', label: 'Special' },
];

const GRID_COLUMNS = 3;
// Small/older Android devices (~320-360px wide) squeeze a 3-column grid of
// 70px-ring medallions + labels down to where labels wrap awkwardly and tap
// targets shrink, 2 columns keeps every medallion at a comfortable, tappable
// size instead of everything just getting proportionally tinier.
const SMALL_SCREEN_BREAKPOINT = 360;
function getGridColumns() {
  return Dimensions.get('window').width < SMALL_SCREEN_BREAKPOINT ? 2 : GRID_COLUMNS;
}

export default function BadgesScreen({ route }) {
  const colors = useThemeColors();
  const currentUser = auth.currentUser;
  const targetUserId = route?.params?.userId || currentUser?.uid;
  const isSelf = route?.params?.isSelf ?? (targetUserId === currentUser?.uid);
  const userName = route?.params?.userName || currentUser?.displayName || 'Someone';

  const [gridColumns, setGridColumns] = useState(getGridColumns);
  useEffect(() => {
    const sub = Dimensions.addEventListener('change', ({ window }) => {
      setGridColumns(window.width < SMALL_SCREEN_BREAKPOINT ? 2 : GRID_COLUMNS);
    });
    return () => sub?.remove?.();
  }, []);

  const [data, setData] = useState(null);
  const [selectedIds, setSelectedIds] = useState([]);
  const [filter, setFilter] = useState('all');
  const [detailBadge, setDetailBadge] = useState(null);
  const [shareBadge, setShareBadge] = useState(null);
  const [importStatus, setImportStatus] = useState(undefined); // undefined = not checked yet, null = no job
  const [showImportSummary, setShowImportSummary] = useState(false);
  const [importSummaryCounts, setImportSummaryCounts] = useState({ newlyUnlockedCount: 0, upgradedCount: 0 });

  useEffect(() => {
    let cancelled = false;
    if (!targetUserId) return;
    getImportJobStatus(targetUserId).then((res) => {
      if (cancelled) return;
      setImportStatus(res.pending ? res : null);
      if (isSelf && !res.pending && res.job && !res.job.summaryShown) {
        setImportSummaryCounts({
          newlyUnlockedCount: res.job.newlyUnlockedCount || 0,
          upgradedCount: res.job.upgradedCount || 0,
        });
        setShowImportSummary(true);
      }
    }).catch(() => { if (!cancelled) setImportStatus(null); });
    return () => { cancelled = true; };
  }, [targetUserId, isSelf]);

  const dismissImportSummary = useCallback(() => {
    setShowImportSummary(false);
    if (isSelf && targetUserId) markImportSummaryShown(targetUserId).catch(() => {});
  }, [isSelf, targetUserId]);

  useEffect(() => {
    let cancelled = false;
    if (!targetUserId) return;
    // Don't bother loading the real badge shelf while the import window is
    // still pending, nothing about it should be shown yet anyway.
    if (importStatus?.pending) return;
    getBadgeShelfData(targetUserId).then((res) => {
      if (cancelled) return;
      setData(res);
      setSelectedIds(res.featuredBadgeIds || []);
    }).catch(() => { if (!cancelled) setData({ all: [], featuredBadgeIds: [] }); });
    return () => { cancelled = true; };
  }, [targetUserId]);

  const unlocked = useMemo(() => (data ? data.all.filter((b) => b.unlocked) : []), [data]);
  const almostThere = useMemo(() => {
    if (!data) return [];
    return data.all
      .filter((b) => !b.unlocked && (b.progress || 0) >= 0.4)
      .sort((a, b) => (b.progress || 0) - (a.progress || 0))
      .slice(0, 5);
  }, [data]);
  const featured = useMemo(() => {
    if (!data) return [];
    const set = new Set(selectedIds);
    const shown = data.all.filter((b) => set.has(b.id));
    shown.sort((a, b) => selectedIds.indexOf(a.id) - selectedIds.indexOf(b.id));
    return shown;
  }, [data, selectedIds]);
  // getBadgeShelfData already computes these server-side (single source of
  // truth for what's shown here vs. anywhere else xp/level is referenced),
  // fall back to a local recompute only if data hasn't resolved that shape yet.
  const localLevelInfo = useMemo(() => computeLevelInfo(computeXP(unlocked)), [unlocked]);
  const levelInfo = data?.levelInfo || localLevelInfo;
  const collectionPercent = data?.collectionPercent ?? (data ? Math.round((unlocked.length / (data.all.length || 1)) * 100) : 0);
  const filtered = useMemo(() => {
    if (!data) return [];
    return data.all.filter((b) => {
      if (filter === 'almost') return !b.unlocked && (b.progress || 0) >= 0.4;
      if (filter === 'all') return true;
      return b.category === filter;
    });
  }, [data, filter]);

  const toggleFeatured = useCallback((badge) => {
    if (!isSelf || !badge.unlocked) return;
    Haptics.selectionAsync();
    setSelectedIds((prev) => {
      const has = prev.includes(badge.id);
      let next;
      if (has) next = prev.filter((id) => id !== badge.id);
      else if (prev.length >= MAX_FEATURED_BADGES) return prev;
      else next = [...prev, badge.id];
      setFeaturedBadges(targetUserId, next).catch(() => {});
      return next;
    });
  }, [isSelf, targetUserId]);

  // Stable across renders (useCallback, no deps that change), this is
  // what lets BadgeMedallion's React.memo actually skip re-rendering
  // medallions untouched by whatever caused THIS screen to re-render
  // (toggling a filter, featuring a different badge, ...). A fresh inline
  // arrow per grid cell would silently defeat that memoization every time.
  const openDetail = useCallback((badge) => setDetailBadge(badge), []);

  const renderGridItem = useCallback(({ item: badge }) => {
    const isFeatured = selectedIds.includes(badge.id);
    return (
      <View style={{ width: `${100 / gridColumns}%`, alignItems: 'center', marginBottom: 22 }}>
        <View>
          <BadgeMedallion badge={badge} size="md" onPress={openDetail} />
          {isFeatured && (
            <View style={{
              position: 'absolute', top: -2, right: -2, width: 20, height: 20, borderRadius: 999,
              backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center',
              borderWidth: 2, borderColor: colors.bg,
            }}>
              <Trophy size={10} color="#fff" />
            </View>
          )}
        </View>
      </View>
    );
  }, [selectedIds, openDetail, colors.primary, colors.bg, gridColumns]);

  // Still figuring out whether an import window is pending, same skeleton
  // either way, so there's no flash of "real" content before we know.
  if (importStatus === undefined) {
    return <BadgesScreenSkeleton />;
  }
  if (importStatus?.pending) {
    return <ImportBadgeWaitingState readyAt={importStatus.job?.readyAt} isSelf={isSelf} />;
  }
  if (data === null) {
    return <BadgesScreenSkeleton />;
  }

  const sheetProps = {
    userId: targetUserId, isSelf,
    isFeatured: detailBadge ? selectedIds.includes(detailBadge.id) : false,
    onToggleFeatured: toggleFeatured,
    onShare: (badge) => { setDetailBadge(null); setShareBadge(badge); },
  };

  const ListHeader = (
    <View>
      {/* Header, unlock count + Collection Level */}
      <View style={{ alignItems: 'center', marginBottom: 20 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Trophy size={22} color={colors.primary} />
          <Text style={{ fontSize: 26, fontFamily: 'Fredoka-SemiBold', color: colors.text }}>
            {unlocked.length} / {data.all.length}
          </Text>
        </View>
        <Text style={{ ...TYPOGRAPHY.overline, color: colors.textSecondary, letterSpacing: 1, marginTop: 2 }}>
          BADGES UNLOCKED
        </Text>
        <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.textSecondary, marginTop: 4 }}>
          {collectionPercent}% collected · {levelInfo.xp} Badge Score
        </Text>

        <View style={{ width: '100%', marginTop: 16 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
            <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.text }}>
              Level {levelInfo.level}, {levelInfo.title}
            </Text>
            <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>
              {levelInfo.xpIntoLevel} / {levelInfo.xpForLevel} XP
            </Text>
          </View>
          <View style={{ height: 8, borderRadius: 999, backgroundColor: colors.surface, overflow: 'hidden' }}>
            <View style={{
              width: `${levelInfo.xpForLevel > 0 ? Math.min(100, (levelInfo.xpIntoLevel / levelInfo.xpForLevel) * 100) : 100}%`,
              height: '100%', backgroundColor: colors.primary, borderRadius: 999,
            }} />
          </View>
        </View>
      </View>

      {/* Filter tabs */}
      <ScrollView horizontal {...tabSwipeGuardProps} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 20 }}>
        {FILTERS.map((f) => (
          <TouchableOpacity
            key={f.key}
            onPress={() => { Haptics.selectionAsync(); setFilter(f.key); }}
            activeOpacity={0.8}
            style={{
              paddingVertical: 8, paddingHorizontal: 16, borderRadius: 999, borderWidth: 1,
              backgroundColor: filter === f.key ? colors.primary : colors.surface,
              borderColor: filter === f.key ? colors.primary : colors.border,
            }}
          >
            <Text style={{ ...TYPOGRAPHY.captionBold, color: filter === f.key ? '#fff' : colors.text }}>{f.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Almost There */}
      {filter === 'all' && almostThere.length > 0 && (
        <View style={{ marginBottom: 24 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 }}>
            <Flame size={16} color={colors.primary} />
            <Text style={{ ...TYPOGRAPHY.title, color: colors.text }}>Almost There</Text>
          </View>
          <View style={{ backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' }}>
            {almostThere.map((b, i) => (
              <TouchableOpacity
                key={b.id}
                onPress={() => setDetailBadge(b)}
                activeOpacity={0.7}
                style={{
                  flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
                  paddingVertical: 12, paddingHorizontal: 14,
                  borderTopWidth: i === 0 ? 0 : 1, borderTopColor: colors.border,
                }}
              >
                <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.text }}>{b.name}</Text>
                <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.primary }}>{b.progressLabel}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      )}

      {/* Featured */}
      {filter === 'all' && featured.length > 0 && (
        <View style={{ marginBottom: 24 }}>
          <Text style={{ ...TYPOGRAPHY.title, color: colors.text, marginBottom: 10 }}>Featured</Text>
          <View style={{ flexDirection: 'row', justifyContent: featured.length >= 5 ? 'space-between' : 'flex-start', gap: featured.length >= 5 ? 0 : 14 }}>
            {featured.map((b) => (
              <BadgeMedallion key={b.id} badge={b} size="xs" showLabel={false} onPress={openDetail} />
            ))}
          </View>
        </View>
      )}

      <Text style={{ ...TYPOGRAPHY.title, color: colors.text, marginBottom: 10 }}>
        {filter === 'all' ? 'All Badges' : FILTERS.find((f) => f.key === filter)?.label}
      </Text>
      {isSelf && filter === 'all' && (
        <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, marginBottom: 14, lineHeight: 17 }}>
          Tap a badge for details. Pin up to {MAX_FEATURED_BADGES} to feature on your profile.
        </Text>
      )}
      {filtered.length === 0 && (
        <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption }}>Nothing here yet.</Text>
      )}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* A real FlatList (not a manual View+flexWrap grid inside a
          ScrollView), with ~44 badges, several continuously animating
          (shine sweeps, pulse glows, sparkles), every one of them used to
          stay mounted and animating even off-screen. Windowing here means
          only what's actually near the viewport is mounted at all, which
          is the other half (along with BadgeMedallion's memoization) of
          what was making this screen feel heavy on a fuller collection. */}
      <FlatList
        data={filtered}
        keyExtractor={(b) => b.id}
        key={gridColumns}
        numColumns={gridColumns}
        renderItem={renderGridItem}
        ListHeaderComponent={ListHeader}
        contentContainerStyle={{ padding: 20, paddingBottom: 48 }}
        removeClippedSubviews
        maxToRenderPerBatch={12}
        windowSize={7}
        initialNumToRender={12}
        showsVerticalScrollIndicator={false}
      />

      <BadgeDetailSheet badge={detailBadge} visible={!!detailBadge} onClose={() => setDetailBadge(null)} {...sheetProps} />
      <BadgeShareModal visible={!!shareBadge} badge={shareBadge} userName={userName} onClose={() => setShareBadge(null)} />
      <ImportBadgeSummaryModal
        visible={showImportSummary}
        newlyUnlockedCount={importSummaryCounts.newlyUnlockedCount}
        upgradedCount={importSummaryCounts.upgradedCount}
        onClose={dismissImportSummary}
      />
    </View>
  );
}
