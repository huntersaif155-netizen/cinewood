import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, AccessibilityInfo, TouchableOpacity } from 'react-native';
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Frosted } from './Frostlight';
import RecentSearches, { RECENT_SEARCHES_KEY } from './RecentSearches';
import { Search, ArrowLeft } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeColors } from '../theme/palette';
import { SPACING } from '../theme/tokens';
import { getKnownTabBarHeight } from './CardMorph';

// ----------------------------------------------------------------------------
// SearchMorph: the Home/Explore search pill grows to fill the whole screen,
// its corners unrounding as it goes, exactly like CardMorph's card-to-detail
// morph (components/CardMorph.js), just with a plain colored container
// instead of a poster/hero. Growing to the full screen (not just to the
// small size of the real search bar) is the whole point, that's what reads
// as "the edges smoothly become the new screen" instead of a small pill
// resizing in place and the rest of the screen cutting in abruptly.
//
//   1. <SearchMorphSource> wraps the pill, measures its rect when pressed.
//   2. <SearchMorphHost> (mounted once, above every screen, in RootNavigator)
//      grows a full-bleed container from that rect to the whole screen
//      (minus the tab bar, same end state CardMorph uses), radius to 0.
//      Inside it, the pill's own icon+text travels from the pill's start
//      spot to TMDbSearchScreen's real bar spot (reported once that screen
//      has actually laid one out, see reportSearchBarRect, cached across
//      opens the same way CardMorph caches header/tab bar heights), while
//      the container's own fill fades from the pill's color to the page
//      background. Only once it's fully grown does the app navigate
//      (animation: 'none' for that push already set in RootNavigator), so
//      the real screen mounts already matching the overlay exactly, then
//      the whole overlay just fades away.
//   3. Going back calls playSearchReturnMorph() from TMDbSearchScreen's own
//      beforeRemove, same reverse-then-pop-then-shrink order as CardMorph.
// ----------------------------------------------------------------------------

const DURATION_MS = 380;
const EASING = Easing.bezier(0.4, 0, 0.2, 1);
const FALLBACK_DISMISS_MS = 2000;

const HEADER_HEIGHT = 56;
let lastRecents = []; // drawn by the morph so the screen is never empty
export function cacheRecentSearches(list) { lastRecents = list; }

export function SearchHeader({ onBack }) {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  return (
    <View style={{ paddingTop: insets.top, backgroundColor: colors.surface }}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} hitSlop={12} accessibilityRole="button" accessibilityLabel="Go back">
          <ArrowLeft size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={{ marginLeft: 28, fontSize: 20, fontWeight: '500', color: colors.text }}>Search</Text>
      </View>
    </View>
  );
}

let hostApi = null;
let knownBarRect = null; // last real-measured TMDbSearchScreen bar rect, in window coordinates
const returnMap = new Map(); // routeKey -> { capsule }

// Called once TMDbSearchScreen's own bar has actually laid out, so later
// morphs grow to the exact pixel instead of an estimate.
export function reportSearchBarRect(rect) {
  if (rect && rect.w > 0 && rect.h > 0) knownBarRect = rect;
}
// TMDbSearchScreen calls this on mount, claims the morph that opened it (a
// safe no-op if this open wasn't a morph at all, e.g. reduce-motion was on).
export function notifySearchMorphReady(routeKey) { hostApi?.ready(routeKey); }
// TMDbSearchScreen's beforeRemove calls this. Returns true if it took over
// the back navigation (it will call doBack() once the overlay covers again).
export function playSearchReturnMorph(routeKey, doBack) { return hostApi ? hostApi.reverse(routeKey, doBack) : false; }
export function forgetSearchMorphReturn(routeKey) { returnMap.delete(routeKey); }
export function canReturnSearchMorph(routeKey) { return returnMap.has(routeKey); }

// Wraps a search capsule. `children` is a render function receiving `open`,
// call open(navigate) on press, navigate() performs the actual navigation
// (or runs immediately with no overlay if reduce-motion is on, or the host
// isn't mounted yet).
export function SearchMorphSource({ children, style, placeholder }) {
  const ref = useRef(null);
  const open = useCallback((navigate) => {
    if (!hostApi) { navigate(); return; }
    AsyncStorage.getItem(RECENT_SEARCHES_KEY)
      .then((raw) => { lastRecents = raw ? JSON.parse(raw) : []; })
      .catch(() => {})
      .finally(() => hostApi?.start({ ref, placeholder, navigate }));
  }, [placeholder]);
  return (
    <View ref={ref} collapsable={false} style={style}>
      {children(open)}
    </View>
  );
}

const lerp = (a, b, t) => { 'worklet'; return a + (b - a) * t; };
const ramp = (t, a, b) => { 'worklet'; return Math.min(Math.max((t - a) / (b - a), 0), 1); };

function SearchMorphBody({ session, W, endH, p, fade, colors }) {
  const { x: cx, y: cy, w: cw, h: ch } = session.capsule;
  const { x: bx, y: by, w: bw, h: bh } = session.bar;
  const startRadius = ch / 2;

  const rootStyle = useAnimatedStyle(() => ({ opacity: fade.value }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: ramp(p.value, 0, 0.7) * 0.35 }));

  // The full-bleed container: grows from the pill's own rect to the whole
  // screen, its rounded corners unrounding as it goes, this is the "edges
  // smoothly becoming the new screen" part.
  const containerStyle = useAnimatedStyle(() => {
    const t = p.value;
    return {
      left: lerp(cx, 0, t),
      top: lerp(cy, 0, t),
      width: lerp(cw, W, t),
      height: lerp(ch, endH, t),
      borderRadius: lerp(startRadius, 0, t),
    };
  });
  // The container's own fill blends from the pill's color to the real
  // page's background early in the grow, so the colour change reads as
  // part of the same surface, not a swap.
  const bgStyle = useAnimatedStyle(() => ({ opacity: ramp(p.value, 0, 0.2) }));

  // The pill's icon+text, travelling from its start spot to the real bar's
  // spot, positioned relative to the container's own moving corner (same
  // technique CardMorph's travelling poster uses).
  // Header and recent searches sit at their final screen positions and arrive
  // while the surface is still growing, so there is no empty middle.
  const headerStyle = useAnimatedStyle(() => ({
    left: -lerp(cx, 0, p.value),
    top: -lerp(cy, 0, p.value),
    opacity: ramp(p.value, 0.25, 0.8),
  }));
  const listStyle = useAnimatedStyle(() => {
    const t = ramp(p.value, 0.35, 1);
    return {
      left: -lerp(cx, 0, p.value),
      top: by + bh + SPACING.sm - lerp(cy, 0, p.value),
      opacity: t,
      transform: [{ translateY: (1 - t) * 28 }],
    };
  });
  const pillStyle = useAnimatedStyle(() => {
    const t = p.value;
    const height = lerp(ch, bh, t);
    return {
      left: lerp(cx, bx, t) - lerp(cx, 0, t),
      top: lerp(cy, by, t) - lerp(cy, 0, t),
      width: lerp(cw, bw, t),
      height,
      borderRadius: height / 2,
    };
  });

  return (
    <Animated.View style={[StyleSheet.absoluteFill, rootStyle]} pointerEvents="none">
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }, scrimStyle]} />
      <Animated.View style={[{ position: 'absolute', overflow: 'hidden' }, containerStyle]}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg }, bgStyle]} />
        <Animated.View style={[{ position: 'absolute', width: W }, headerStyle]}>
          <SearchHeader />
        </Animated.View>
        <Animated.View style={[{ position: 'absolute', width: W }, listStyle]}>
          <RecentSearches terms={lastRecents} colors={colors} />
        </Animated.View>
        <Animated.View style={[styles.pill, { backgroundColor: colors.surface }, pillStyle]}>
          <Search size={17} color={colors.textSecondary} />
          <Text style={[styles.pillText, { color: colors.textSecondary }]} numberOfLines={1}>Search movies & shows…</Text>
          {/* Same snow as the real bar, from the first frame, at its final size. */}
          <View pointerEvents="none" style={{ position: 'absolute', top: 1, left: 1, width: bw - 2, height: bh - 2 }}>
            <Frosted radius={26} depth={6} seed={4} />
          </View>
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

export function SearchMorphHost() {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const rootRef = useRef(null);
  const sizeRef = useRef({ w: 0, h: 0 });
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [session, setSession] = useState(null);
  const sessionRef = useRef(null);
  const busyRef = useRef(false);
  const idRef = useRef(0);
  const reduceMotionRef = useRef(false);
  const pendingReturnRef = useRef(null);
  const fallbackTimerRef = useRef(null);
  const p = useSharedValue(0);
  const fade = useSharedValue(1);

  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled?.().then((v) => { if (alive) reduceMotionRef.current = !!v; }).catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (v) => { reduceMotionRef.current = !!v; });
    return () => { alive = false; sub?.remove?.(); };
  }, []);

  const clear = useCallback(() => {
    clearTimeout(fallbackTimerRef.current);
    sessionRef.current = null;
    busyRef.current = false;
    pendingReturnRef.current = null;
    p.value = 0;
    fade.value = 1;
    setSession(null);
  }, [p, fade]);

  const fadeOut = useCallback(() => {
    fade.value = withTiming(0, { duration: 150 }, (fin) => { if (fin) runOnJS(clear)(); });
  }, [fade, clear]);

  const onExpanded = useCallback(() => {
    const s = sessionRef.current;
    if (!s) return;
    pendingReturnRef.current = { capsule: s.capsule };
    fallbackTimerRef.current = setTimeout(fadeOut, FALLBACK_DISMISS_MS);
    try { s.navigate(); } catch (e) { fadeOut(); }
  }, [fadeOut]);

  const ready = useCallback((routeKey) => {
    if (!pendingReturnRef.current) return;
    clearTimeout(fallbackTimerRef.current);
    returnMap.set(routeKey, pendingReturnRef.current);
    pendingReturnRef.current = null;
    // A beat so the real bar has actually painted at this exact rect before
    // the overlay reveals it, same settle gap CardMorph uses for the card.
    setTimeout(fadeOut, 60);
  }, [fadeOut]);

  const barRectFor = useCallback((ox, oy) => {
    const W = sizeRef.current.w;
    if (knownBarRect) return { x: knownBarRect.x - ox, y: knownBarRect.y - oy, w: knownBarRect.w, h: knownBarRect.h };
    return { x: 20, y: insets.top + HEADER_HEIGHT + SPACING.sm, w: Math.max(W - 40, 0), h: 52 };
  }, [insets.top]);

  const start = useCallback((opts) => {
    if (busyRef.current) return;
    const node = opts.ref?.current;
    const root = rootRef.current;
    if (reduceMotionRef.current || !node?.measureInWindow || !root?.measureInWindow || !sizeRef.current.w) {
      opts.navigate();
      return;
    }
    busyRef.current = true;
    node.measureInWindow((x, y, w, h) => {
      root.measureInWindow((ox, oy) => {
        if (!(w > 0 && h > 0)) { opts.navigate(); busyRef.current = false; return; }
        const s = {
          id: ++idRef.current,
          reverse: false,
          capsule: { x: x - ox, y: y - oy, w, h },
          bar: barRectFor(ox, oy),
          placeholder: opts.placeholder,
          navigate: opts.navigate,
        };
        sessionRef.current = s;
        setSession(s);
      });
    });
  }, [barRectFor]);

  const reverse = useCallback((routeKey, doBack) => {
    const rec = returnMap.get(routeKey);
    if (!rec) return false;
    returnMap.delete(routeKey);
    if (busyRef.current || reduceMotionRef.current || !sizeRef.current.w) return false;
    busyRef.current = true;
    const root = rootRef.current;
    root?.measureInWindow((ox, oy) => {
      const s = {
        id: ++idRef.current,
        reverse: true,
        capsule: rec.capsule,
        bar: barRectFor(ox, oy),
        doBack,
      };
      sessionRef.current = s;
      setSession(s);
    });
    return true;
  }, [barRectFor]);

  useEffect(() => {
    if (!session) return undefined;
    if (session.reverse) {
      p.value = 1;
      fade.value = 1;
      const t1 = setTimeout(() => { try { session.doBack?.(); } catch (e) { /* ignore */ } }, 20);
      const t2 = setTimeout(() => {
        p.value = withTiming(0, { duration: DURATION_MS, easing: EASING }, (fin) => {
          if (fin) runOnJS(fadeOut)();
        });
      }, 50);
      return () => { clearTimeout(t1); clearTimeout(t2); };
    }
    p.value = 0;
    fade.value = 1;
    p.value = withTiming(1, { duration: DURATION_MS, easing: EASING }, (fin) => {
      if (fin) runOnJS(onExpanded)();
    });
    return undefined;
  }, [session, p, fade, onExpanded, fadeOut]);

  useEffect(() => {
    hostApi = { start, ready, reverse };
    return () => { if (hostApi && hostApi.start === start) hostApi = null; };
  }, [start, ready, reverse]);

  // Same end state CardMorph grows a card to: full width, from the very top
  // of the screen down to the top of the (still visible) tab bar. Reuses
  // CardMorph's own real measurement once it has one, instead of a second,
  // possibly slightly different, guess.
  const tabH = getKnownTabBarHeight() ?? (56 + Math.max(insets.bottom, 8));

  return (
    <View
      ref={rootRef}
      collapsable={false}
      pointerEvents={session ? 'auto' : 'none'}
      style={StyleSheet.absoluteFill}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        const next = { w: width, h: height };
        sizeRef.current = next;
        setSize(next);
      }}
    >
      {session && size.w > 0 ? (
        <SearchMorphBody
          session={session}
          W={size.w}
          endH={Math.max(size.h - tabH, 0)}
          p={p}
          fade={fade}
          colors={colors}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { height: HEADER_HEIGHT, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18 },
  pillText: { position: 'absolute', left: 42, right: 16, fontFamily: 'Nunito', fontSize: 15 },
  pill: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
});
