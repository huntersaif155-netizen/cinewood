import React, { useEffect, useState, useMemo, useRef } from 'react';
import { View, Text, TouchableOpacity, Dimensions } from 'react-native';
import * as Haptics from 'expo-haptics';
import { ChevronRight } from 'lucide-react-native';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { getBadgeShelfData, setFeaturedBadges, markFeaturedBadgesReordered, getImportJobStatus } from '../services/badges';
import { MAX_FEATURED_BADGES } from '../data/badges';
import DraggableFeaturedBadge from './DraggableFeaturedBadge';
import BadgeMedallion from './BadgeMedallion';
import BadgeDetailSheet from './BadgeDetailSheet';
import BadgeShareModal from './BadgeShareModal';
import { SkeletonBlock } from './Skeleton';

const RARITY_RANK = { legendary: 0, epic: 1, rare: 2, common: 3 };
const { width: SCREEN_W } = Dimensions.get('window');
const ROW_PADDING = 40; // approx horizontal padding of whatever screen embeds this (px-5 on both sides elsewhere in the app)
const SLOT_WIDTH = Math.min(96, (SCREEN_W - ROW_PADDING) / MAX_FEATURED_BADGES);

function defaultOrder(all) {
  // Best-to-worst by rarity is the sane default before anyone's touched
  // the order — legendary/epic first, common last.
  return [...all]
    .filter((b) => b.unlocked)
    .sort((a, b) => RARITY_RANK[a.rarity] - RARITY_RANK[b.rarity])
    .slice(0, MAX_FEATURED_BADGES)
    .map((b) => b.id);
}

// The compact featured row used on Profile/PublicProfile — up to 4 badges
// in one line, defaulting best-rarity-first. Tap a badge opens its detail
// sheet (see DraggableFeaturedBadge for why tap/drag share one gesture
// model rather than tap-navigates + long-press-detail like the rest of
// the app); the "See all badges" header link is what goes to the full
// BadgesScreen. Long-press-and-move reorders — own profile only.
export default function BadgeShelf({ userId, navigation, isSelf = false, userName, onLoaded }) {
  const colors = useThemeColors();
  const [data, setData] = useState(null);
  const [order, setOrder] = useState([]); // ordered array of badge ids currently shown
  const [detailBadge, setDetailBadge] = useState(null);
  const [shareBadge, setShareBadge] = useState(null);
  const [draggingIndex, setDraggingIndex] = useState(null);
  // Optimistic local flip so the hint disappears the instant a reorder
  // actually happens, without waiting on a refetch of `data`. ORed with
  // `data?.hasReorderedFeaturedBadges` below — whichever says "seen it"
  // wins, and it only ever goes false->true, never back.
  const [justReordered, setJustReordered] = useState(false);
  const [importPending, setImportPending] = useState(undefined); // undefined = not checked yet

  // Live reorder state kept in a ref (not React state) during an active
  // drag — the array needs to be read/written on every pixel of movement,
  // which is exactly what refs are for; `order` state is only synced at
  // drag end so the row's actual re-render (item snapping into its new
  // slot) happens once, not on every frame of the gesture.
  const liveOrderRef = useRef([]);
  // Target position is computed as (index at pickup) + (total finger
  // movement / slot width) — both fixed reference points for the whole
  // gesture — rather than from the item's current (shifting) position,
  // which would compound error every time a swap happens mid-drag.
  const dragStartIndexRef = useRef(-1);
  const draggedIdRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    if (!userId) return;
    getImportJobStatus(userId).then((res) => {
      if (cancelled) return;
      setImportPending(res.pending);
      // A pending import window means the real badge state shouldn't be
      // shown yet at all (see BadgesScreen/ImportBadgeWaitingState) — no
      // point paying for getBadgeShelfData's read if we're not going to
      // show its result.
      if (!res.pending) {
        getBadgeShelfData(userId).then((r) => {
          if (cancelled) return;
          setData(r);
          const initial = r.featuredBadgeIds?.length ? r.featuredBadgeIds : defaultOrder(r.all);
          setOrder(initial);
          onLoaded?.(r.all.filter((b) => b.unlocked).length);
        }).catch(() => {
          if (cancelled) return;
          setData({ all: [], featuredBadgeIds: [] });
          onLoaded?.(0);
        });
      }
    }).catch(() => { if (!cancelled) setImportPending(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const unlockedCount = useMemo(() => (data ? data.all.filter((b) => b.unlocked).length : 0), [data]);
  const byId = useMemo(() => {
    const map = {};
    (data?.all || []).forEach((b) => { map[b.id] = b; });
    return map;
  }, [data]);

  const shown = order.map((id) => byId[id]).filter(Boolean);

  const goToFullShelf = () => {
    if (!navigation) return;
    Haptics.selectionAsync();
    navigation.navigate('Badges', { userId, isSelf, userName });
  };

  const handleDragStart = (index) => {
    liveOrderRef.current = [...order];
    dragStartIndexRef.current = index;
    draggedIdRef.current = order[index];
    setDraggingIndex(index);
  };

  const handleDragMove = (dx, slotWidth) => {
    const current = liveOrderRef.current;
    const id = draggedIdRef.current;
    if (!id) return;
    const from = current.indexOf(id);
    const rawTarget = dragStartIndexRef.current + Math.round(dx / slotWidth);
    const targetIndex = Math.max(0, Math.min(current.length - 1, rawTarget));
    if (targetIndex === from) return;
    const next = [...current];
    next.splice(from, 1);
    next.splice(targetIndex, 0, id);
    liveOrderRef.current = next;
    setOrder(next);
  };

  const handleDragEnd = () => {
    // Compare against the order snapshot handleDragStart took (before any
    // move) — a tap that never crosses the swap threshold still fires
    // this same handler, and that's not a "successful reorder."
    const actuallyMoved = draggedIdRef.current
      && liveOrderRef.current.indexOf(draggedIdRef.current) !== dragStartIndexRef.current;
    setDraggingIndex(null);
    dragStartIndexRef.current = -1;
    draggedIdRef.current = null;
    if (!isSelf) return;
    setFeaturedBadges(userId, liveOrderRef.current).catch(() => {});
    if (actuallyMoved && !justReordered && !data?.hasReorderedFeaturedBadges) {
      setJustReordered(true);
      markFeaturedBadgesReordered(userId).catch(() => {});
    }
  };

  // The detail sheet opened from this row can only ever be showing one of
  // the badges already in `order` — so "un-feature" is the only sensible
  // meaning of its Pin toggle here (adding a *new* badge to the featured
  // set happens from the full grid on BadgesScreen, which has its own
  // toggle already).
  const handleUnfeature = (badge) => {
    const next = order.filter((id) => id !== badge.id);
    setOrder(next);
    setDetailBadge(null);
    if (isSelf) setFeaturedBadges(userId, next).catch(() => {});
  };

  if (importPending) {
    // Same "still counting up your import" framing as the full Badges
    // screen (see ImportBadgeWaitingState) — compact enough to fit the
    // featured row's footprint rather than a full illustration.
    return (
      <View>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, marginBottom: 12 }}>
          <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text }}>Badges</Text>
        </View>
        <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption }}>
          {isSelf ? "Counting up your import — check back in a bit." : 'Still catching up on a recent import.'}
        </Text>
      </View>
    );
  }

  if (data === null) {
    // Matches the real row's shape (medallion-sized circle + caption line,
    // MAX_FEATURED_BADGES across at the same slot width) instead of a
    // generic spinner, so there's no layout shift when real badges swap in.
    return (
      <View>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, marginBottom: 12 }}>
          <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text }}>Badges</Text>
        </View>
        <View style={{ flexDirection: 'row' }}>
          {Array.from({ length: MAX_FEATURED_BADGES }).map((_, i) => (
            <View key={i} style={{ width: SLOT_WIDTH, alignItems: 'center' }}>
              <SkeletonBlock width={50} height={50} radius={999} />
              <SkeletonBlock width={40} height={9} radius={4} style={{ marginTop: 6 }} />
            </View>
          ))}
        </View>
      </View>
    );
  }

  return (
    <View>
      <TouchableOpacity
        activeOpacity={0.7}
        onPress={goToFullShelf}
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
          <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text }}>Badges</Text>
          <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.textSecondary }}>{unlockedCount}/{data.all.length}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          <Text style={{ color: colors.primary, ...TYPOGRAPHY.captionBold }}>See all badges</Text>
          <ChevronRight size={16} color={colors.primary} />
        </View>
      </TouchableOpacity>

      {shown.length === 0 ? (
        <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption }}>
          {isSelf ? 'Rate a few titles to start earning badges.' : "Hasn't earned any badges yet."}
        </Text>
      ) : (
        <View style={{ flexDirection: 'row', justifyContent: shown.length >= MAX_FEATURED_BADGES ? 'space-between' : 'flex-start', gap: shown.length >= MAX_FEATURED_BADGES ? 0 : 16 }}>
          {shown.map((badge, i) => (
            isSelf ? (
              <DraggableFeaturedBadge
                key={badge.id}
                badge={badge}
                index={i}
                slotWidth={SLOT_WIDTH}
                isDraggingAny={draggingIndex !== null}
                onDragStart={handleDragStart}
                onDragMove={handleDragMove}
                onDragEnd={handleDragEnd}
                onTap={(b) => setDetailBadge(b)}
              />
            ) : (
              <TouchableOpacity key={badge.id} activeOpacity={0.8} onPress={() => setDetailBadge(badge)}>
                <BadgeMedallion badge={badge} size="featured" showLabel={false} />
              </TouchableOpacity>
            )
          ))}
        </View>
      )}

      {isSelf && shown.length > 1 && !justReordered && !data?.hasReorderedFeaturedBadges && (
        <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.micro, marginTop: 10, textAlign: 'center' }}>
          Hold and drag to reorder
        </Text>
      )}

      <BadgeDetailSheet
        badge={detailBadge}
        visible={!!detailBadge}
        onClose={() => setDetailBadge(null)}
        userId={userId}
        isSelf={isSelf}
        isFeatured={detailBadge ? order.includes(detailBadge.id) : false}
        onToggleFeatured={handleUnfeature}
        onShare={(badge) => { setDetailBadge(null); setShareBadge(badge); }}
      />
      <BadgeShareModal visible={!!shareBadge} badge={shareBadge} userName={userName} onClose={() => setShareBadge(null)} />
    </View>
  );
}
