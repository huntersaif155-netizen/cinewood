import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Image as RNImage, StyleSheet, Platform, AccessibilityInfo, BackHandler } from 'react-native';
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeColors } from '../theme/palette';
import ContentDetailSkeleton, { HERO_HEIGHT } from './ContentDetailSkeleton';
import { showQuickActions } from './QuickActions';

// ----------------------------------------------------------------------------
// CardMorph, tap a title card and the card itself grows into the content
// detail screen's skeleton.
//
// How it works (and why it's built this way):
//   1. <MorphSource> wraps a card and measures its exact on-screen rect when
//      it's tapped.
//   2. <MorphHost> (mounted once, above every screen, in RootNavigator) draws
//      a clipped container at exactly that rect, then grows it on the UI
//      thread (Reanimated) to the detail screen's real footprint: full width,
//      from the top of the screen down to the top of the tab bar. While it
//      grows, the card's poster travels to the hero slot and fades out as
//      the detail skeleton fades in underneath it.
//   3. Coming BACK is the same animation in reverse: the detail screen's
//      beforeRemove hook calls playReturnMorph(), the overlay covers the
//      screen with the skeleton, the screen is popped silently underneath,
//      and the container shrinks back into the exact card it came from
//      (rect remembered per route key).
//   4. Only once the container fully covers the screen does the app navigate
//      (animation: 'none' for that one push, see RootNavigator). The real
//      screen mounts under the overlay already showing the identical
//      skeleton (same component, same shimmer clock, same header strip), so
//      the overlay just fades away with no visible handoff.
//
// This deliberately does NOT use Reanimated's shared-element transitions,
// those are experimental and unreliable with native-stack. This is plain
// Reanimated + one overlay, so it works on whatever versions are installed.
// ----------------------------------------------------------------------------

const DURATION_MS = 380;
const EASING = Easing.bezier(0.4, 0, 0.2, 1);
const FALLBACK_DISMISS_MS = 2000;

let hostApi = null;
let knownHeaderHeight = null;
let knownTabBarHeight = null;
// Where each morph-opened detail screen should shrink back to, keyed by
// route key. `pendingReturn` is the record from the morph that is currently
// opening a screen; that screen claims it when it mounts (notifyDetailReady).
let pendingReturn = null;
const returnMap = new Map();

// Called by ContentDetailScreen (real native header height) and
// BottomTabBar (real tab bar height) so the overlay's end state matches the
// real layout to the pixel instead of relying on estimates.
export function reportHeaderHeight(h) { if (h > 0) knownHeaderHeight = h; }
export function setTabBarHeight(h) { if (h > 0) knownTabBarHeight = h; }
// So other morphs (components/SearchMorph.js) that also end at "full
// screen, above the tab bar" use the exact same real measurement instead
// of a second, possibly slightly different, guess.
export function getKnownTabBarHeight() { return knownTabBarHeight; }
// Called by ContentDetailScreen once it has mounted, tells the overlay it
// can fade away now.
export function notifyDetailReady(routeKey) { hostApi?.detailReady(routeKey); }
// Detail screen's beforeRemove calls this. Returns true if it took over the
// back navigation (it will call doBack() once the overlay is covering).
export function playReturnMorph(routeKey, doBack, snapshot) { return hostApi ? hostApi.reverse(routeKey, doBack, snapshot) : false; }
export function forgetMorphReturn(routeKey) { returnMap.delete(routeKey); }
export function canReturnMorph(routeKey) { return returnMap.has(routeKey); }

// Convenience for the common "open this contentId" case. With `open` (from a
// MorphSource) the card morphs, then pushes; without it, it's a plain navigate.
export function goDetail(open, navigation, contentId) {
  const go = () => navigation.navigate('ContentDetail', { contentId, morph: !!open });
  if (open) open(() => go); else go();
}
// For handlers that do async work first (ensureContentDoc etc.): `work`
// resolves to the function that navigates, or null to cancel. With `open`
// it runs in parallel with the morph; without it, it runs then navigates.
export async function runMorph(open, work) {
  if (open) { open(work); return; }
  const go = await work();
  if (typeof go === 'function') go();
}

export function startMorph(opts) {
  if (hostApi) { hostApi.start(opts); return; }
  // Host not mounted (shouldn't happen), behave exactly like a normal tap.
  Promise.resolve().then(() => opts.prepare()).then((go) => { if (typeof go === 'function') go(); }).catch(() => {});
}

// Wraps one card. Children is a render function receiving `open`:
//   open(prepare), prepare() may be async and must resolve to a function
//   that performs the navigation (or null to cancel). It starts running
//   immediately at tap time, in parallel with the animation, so data work
//   (e.g. ensureContentDoc) overlaps the 300ms morph instead of following it.
export function MorphSource({
  children, style,
  box,           // { x, y, w, h } or { x, y, wFrac, aspect }, the poster's rect inside the card. Default: full-width 2:3 at the top-left.
  radius = 10,   // corner radius of the card
  boxRadius,     // corner radius of the poster (defaults to `radius`)
  poster,        // poster/backdrop image uri shown in the traveling image
  nativeImage = false, // true if the on-screen card uses RN's <Image> (so the overlay hits the same image cache)
  visual,        // optional custom node rendered inside the traveling image layer (instead of `poster`)
  decor,         // optional node (e.g. rating pill) drawn over the traveling image
  bg,            // card background (defaults to the page background)
  borderColor,   // 1px card border that fades out as it grows
  settleMs,      // how long to keep covering after the detail screen mounts
}) {
  const ref = useRef(null);
  const latest = useRef({});
  latest.current = { box, radius, boxRadius, poster, nativeImage, visual, decor, bg, borderColor, settleMs };

  const open = useCallback((prepare) => {
    startMorph({ ...latest.current, ref, prepare });
  }, []);

  // quick(item) opens the hold-to-reveal actions menu (components/QuickActions.js)
  // for this card. It measures the poster's on-screen rect the same way the
  // morph does, so the poster can grow out of exactly where it sits.
  const quick = useCallback((item) => {
    ref.current?.measureInWindow((x, y, cw, ch) => {
      const b = latest.current.box || { x: 0, y: 0, wFrac: 1, aspect: 1.5 };
      const bw = b.w != null ? b.w : cw * (b.wFrac != null ? b.wFrac : 1);
      const bh = b.h != null ? b.h : (b.hFrac != null ? ch * b.hFrac : bw * (b.aspect != null ? b.aspect : 1.5));
      showQuickActions({
        item,
        rect: { x: x + (b.x || 0), y: y + (b.y || 0), w: bw, h: bh },
        radius: latest.current.boxRadius ?? latest.current.radius ?? 10,
      });
    });
  }, []);

  return (
    <View ref={ref} collapsable={false} style={style}>
      {typeof children === 'function' ? children(open, quick) : children}
    </View>
  );
}

const lerp = (a, b, t) => { 'worklet'; return a + (b - a) * t; };
const ramp = (t, a, b) => { 'worklet'; return Math.min(Math.max((t - a) / (b - a), 0), 1); };

function MorphOverlay({ session, W, endH, hdr, p, fade, colors }) {
  const { card, box, radius, boxRadius, borderColor } = session;
  const cx = card.x; const cy = card.y; const cw = card.w; const ch = card.h;
  const bx = cx + box.x; const by = cy + box.y; const bw = box.w; const bh = box.h;
  const hasBorder = !!borderColor;

  const rootStyle = useAnimatedStyle(() => ({ opacity: fade.value }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: ramp(p.value, 0, 0.7) * 0.45 }));

  const containerStyle = useAnimatedStyle(() => {
    const t = p.value;
    return {
      left: lerp(cx, 0, t),
      top: lerp(cy, 0, t),
      width: lerp(cw, W, t),
      height: lerp(ch, endH, t),
      borderRadius: lerp(radius, 0, t),
      borderWidth: hasBorder ? 1 - ramp(t, 0, 0.25) : 0,
    };
  });
  const bgStyle = useAnimatedStyle(() => ({ opacity: ramp(p.value, 0, 0.18) }));

  const skelStyle = useAnimatedStyle(() => {
    const t = p.value;
    return {
      left: -lerp(cx, 0, t),
      top: -lerp(cy, 0, t),
      opacity: ramp(t, 0.45, 1),
    };
  });

  const imageStyle = useAnimatedStyle(() => {
    const t = p.value;
    return {
      left: lerp(bx, 0, t) - lerp(cx, 0, t),
      top: lerp(by, hdr, t) - lerp(cy, 0, t),
      width: lerp(bw, W, t),
      height: lerp(bh, HERO_HEIGHT, t),
      borderRadius: lerp(boxRadius, 0, t),
      opacity: 1 - ramp(t, 0.75, 1),
    };
  });

  const ImageComp = session.nativeImage ? RNImage : Image;
  const imageProps = session.nativeImage
    ? { resizeMode: 'cover' }
    : { contentFit: 'cover', cachePolicy: 'memory-disk', transition: 0 };

  return (
    <Animated.View style={[StyleSheet.absoluteFill, rootStyle]} pointerEvents="auto">
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }, scrimStyle]} pointerEvents="none" />
      <Animated.View
        pointerEvents="none"
        style={[{ position: 'absolute', overflow: 'hidden', borderColor: borderColor || 'transparent' }, containerStyle]}
      >
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: session.bg || colors.bg }, bgStyle]} />

        {/* Detail skeleton, pinned to the screen (not to the growing container) so it's revealed rather than scaled. */}
        <Animated.View style={[{ position: 'absolute', width: W, height: endH, backgroundColor: colors.bg }, skelStyle]}>
          <View style={{ height: hdr, backgroundColor: colors.surface }} />
          {session.snapshot ? (
            // Coming back: an exact picture of the screen being left (see
            // ContentDetailScreen's beforeRemove), so there's no content->skeleton swap.
            <RNImage source={{ uri: session.snapshot }} style={{ width: W, height: Math.max(endH - hdr, 0) }} resizeMode="stretch" fadeDuration={0} />
          ) : (
            <View style={{ flex: 1, overflow: 'hidden' }}>
              <ContentDetailSkeleton />
            </View>
          )}
        </Animated.View>

        {/* The card's own poster, traveling to the hero slot. */}
        <Animated.View style={[{ position: 'absolute', overflow: 'hidden', backgroundColor: colors.surface }, imageStyle]}>
          {session.visual ? session.visual : (
            session.poster ? <ImageComp source={{ uri: session.poster }} style={StyleSheet.absoluteFill} {...imageProps} /> : null
          )}
          {session.decor || null}
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

// Mount exactly once, above everything (see RootNavigator).
export function MorphHost() {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const rootRef = useRef(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const sizeRef = useRef(size);
  const [session, setSession] = useState(null);
  const sessionRef = useRef(null);
  const busyRef = useRef(false);
  const expandedRef = useRef(false);
  const idRef = useRef(0);
  const reduceMotionRef = useRef(false);
  const fallbackTimerRef = useRef(null);
  const settleTimerRef = useRef(null);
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
    clearTimeout(settleTimerRef.current);
    sessionRef.current = null;
    expandedRef.current = false;
    busyRef.current = false;
    pendingReturn = null;
    p.value = 0;
    fade.value = 1;
    setSession(null);
  }, [p, fade]);

  const fadeOut = useCallback(() => {
    fade.value = withTiming(0, { duration: 170 }, (fin) => { if (fin) runOnJS(clear)(); });
  }, [fade, clear]);

  const onExpanded = useCallback(async () => {
    const s = sessionRef.current;
    if (!s) return;
    let go = null;
    try { go = await s.prep; } catch (e) { go = null; }
    if (sessionRef.current !== s) return;
    if (typeof go !== 'function') {
      // Nothing to open (e.g. the content lookup failed and already showed its
      // own alert), shrink back into the card instead of leaving a dead screen.
      p.value = withTiming(0, { duration: 220, easing: EASING }, (fin) => { if (fin) runOnJS(clear)(); });
      return;
    }
    expandedRef.current = true;
    pendingReturn = s;
    fallbackTimerRef.current = setTimeout(fadeOut, FALLBACK_DISMISS_MS);
    try { go(); } catch (e) { fadeOut(); }
  }, [p, clear, fadeOut]);

  const detailReady = useCallback((routeKey) => {
    if (!expandedRef.current) return;
    if (routeKey && pendingReturn) { returnMap.set(routeKey, pendingReturn); pendingReturn = null; }
    clearTimeout(settleTimerRef.current);
    settleTimerRef.current = setTimeout(fadeOut, sessionRef.current?.settleMs ?? 80);
  }, [fadeOut]);

  // Reverse morph: overlay covers the screen (skeleton look), the caller
  // pops the screen silently underneath, then the container shrinks back
  // into the card the screen was opened from.
  const reverse = useCallback((routeKey, doBack, snapshot) => {
    const rec = returnMap.get(routeKey);
    if (!rec) return false;
    returnMap.delete(routeKey);
    if (busyRef.current || reduceMotionRef.current || !sizeRef.current.w) return false;
    busyRef.current = true;
    const s = { ...rec, id: ++idRef.current, reverse: true, doBack, snapshot: snapshot || null };
    sessionRef.current = s;
    setSession(s);
    return true;
  }, []);

  const start = useCallback((opts) => {
    if (busyRef.current) return;
    busyRef.current = true;

    // Data work starts now, in parallel with the animation.
    const prep = Promise.resolve().then(() => opts.prepare());
    const plain = () => {
      prep
        .then((go) => { if (typeof go === 'function') go(); })
        .catch(() => {})
        .finally(() => { busyRef.current = false; });
    };

    const node = opts.ref?.current;
    const root = rootRef.current;
    if (reduceMotionRef.current || !node?.measureInWindow || !root?.measureInWindow || !sizeRef.current.w) {
      plain();
      return;
    }

    node.measureInWindow((x, y, w, h) => {
      root.measureInWindow((ox, oy) => {
        if (!(w > 0 && h > 0)) { plain(); return; }
        const cw = w; const ch = h;
        const b = opts.box || { x: 0, y: 0, wFrac: 1, aspect: 1.5 };
        const bw = b.w != null ? b.w : cw * (b.wFrac != null ? b.wFrac : 1);
        const bh = b.h != null ? b.h : (b.hFrac != null ? ch * b.hFrac : bw * (b.aspect != null ? b.aspect : 1.5));
        const radius = opts.radius != null ? opts.radius : 10;
        const s = {
          id: ++idRef.current,
          prep,
          card: { x: x - ox, y: y - oy, w: cw, h: ch },
          box: { x: b.x || 0, y: b.centerY ? (ch - bh) / 2 : (b.y || 0), w: bw, h: bh },
          radius,
          boxRadius: opts.boxRadius != null ? opts.boxRadius : radius,
          poster: opts.poster,
          nativeImage: !!opts.nativeImage,
          visual: opts.visual,
          decor: opts.decor,
          bg: opts.bg,
          borderColor: opts.borderColor,
          settleMs: opts.settleMs,
        };
        sessionRef.current = s;
        setSession(s);
      });
    });
  }, []);

  useEffect(() => {
    if (!session) return undefined;
    if (session.reverse) {
      p.value = 1;
      fade.value = 0;
      fade.value = withTiming(1, { duration: 90 });
      const t1 = setTimeout(() => { try { session.doBack?.(); } catch (e) { /* ignore */ } }, 90);
      // Leave time for the silent pop underneath before revealing the card.
      const t2 = setTimeout(() => {
        p.value = withTiming(0, { duration: 340, easing: EASING }, (fin) => {
          if (fin) runOnJS(fadeOut)();
        });
      }, 180);
      return () => { clearTimeout(t1); clearTimeout(t2); };
    }
    p.value = 0;
    fade.value = 1;
    p.value = withTiming(1, { duration: DURATION_MS, easing: EASING }, (fin) => {
      if (fin) runOnJS(onExpanded)();
    });
    return undefined;
  }, [session, p, fade, onExpanded, fadeOut]);

  // Swallow Android's hardware back while a morph is on screen so it can't
  // pop the screen underneath mid-animation.
  useEffect(() => {
    if (!session) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [session]);

  useEffect(() => {
    hostApi = { start, detailReady, reverse };
    return () => { if (hostApi && hostApi.start === start) hostApi = null; };
  }, [start, detailReady, reverse]);

  const tabH = knownTabBarHeight != null ? knownTabBarHeight : 56 + Math.max(insets.bottom, 8);
  const hdr = knownHeaderHeight != null ? knownHeaderHeight : insets.top + (Platform.OS === 'ios' ? 44 : 56);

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
        <MorphOverlay
          key={session.id}
          session={session}
          W={size.w}
          endH={Math.max(size.h - tabH, 0)}
          hdr={hdr}
          p={p}
          fade={fade}
          colors={colors}
        />
      ) : null}
    </View>
  );
}
