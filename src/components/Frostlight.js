import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AppState, View, StyleSheet, useWindowDimensions } from 'react-native';
import Svg, { Circle, Defs, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { useIsFocused } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../services/firebase';
import { useLiteMode } from '../services/performance';
import { useThemeColors } from '../theme/palette';

// Buttercup's Frostlight, a winter premiere. Switched on for everyone from
// the developer panel (appConfig/theme, admin-only writes).
const CACHE_KEY = 'frostlightOn';
const themeRef = () => doc(db, 'appConfig', 'theme');

// One shared listener for the whole app, however many components ask.
let value = false;
let stop = null;
const listeners = new Set();
const publish = (next) => {
  if (next === value) return;
  value = next;
  listeners.forEach((l) => l());
};
function subscribe(listener) {
  listeners.add(listener);
  if (!stop) {
    let live = false;
    AsyncStorage.getItem(CACHE_KEY).then((v) => { if (!live) publish(v === '1'); }).catch(() => {});
    stop = onSnapshot(themeRef(), (snap) => {
      live = true;
      const next = !!snap.data()?.frostlight;
      publish(next);
      AsyncStorage.setItem(CACHE_KEY, next ? '1' : '0').catch(() => {});
    }, () => { stop = null; });
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size && stop) { stop(); stop = null; }
  };
}
export const useFrostlight = () => useSyncExternalStore(subscribe, () => value);
export const setFrostlight = (on) => setDoc(themeRef(), { frostlight: on }, { merge: true });

export function useFestivePalette() {
  const { bg } = useThemeColors();
  const n = parseInt(bg.slice(1), 16);
  const dark = ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 < 128;
  return {
    dark,
    gold: dark ? '#E3C58A' : '#A87C32',
    burgundy: '#8A2F3F',
    evergreen: '#1F5C49',
    winter: '#3D6E99',
    ice: dark ? '#BFE0FA' : '#6F9CC4',
    snow: dark ? '#EAF4FC' : '#86A3C0',
  };
}

function useAppActive() {
  const [active, setActive] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    return () => sub.remove();
  }, []);
  return active;
}

// Loops 0..1 only while the screen is visible, the app is open and motion is allowed.
function useLoop(duration, reverse = false) {
  const focused = useIsFocused();
  const active = useAppActive();
  const reduced = useReducedMotion();
  const lite = useLiteMode();
  const t = useSharedValue(0);
  useEffect(() => {
    if (!focused || !active || reduced || lite) return undefined;
    t.value = 0;
    t.value = withRepeat(withTiming(1, { duration, easing: reverse ? Easing.inOut(Easing.sin) : Easing.linear }), -1, reverse);
    return () => cancelAnimation(t);
  }, [focused, active, reduced, lite]);
  return t;
}

// Six-branched crystal of radius r around (0,0). Variants differ in their barbs.
function crystal(r, variant = 0) {
  const barbs = [[[0.55, 0.34]], [[0.4, 0.26], [0.7, 0.2]], [[0.68, 0.3]]][variant % 3];
  let d = '';
  for (let k = 0; k < 6; k += 1) {
    const a = (k * Math.PI) / 3;
    const at = (dist, ang, ox = 0, oy = 0) => `${(ox + Math.cos(ang) * dist).toFixed(1)} ${(oy + Math.sin(ang) * dist).toFixed(1)}`;
    d += `M0 0L${at(r, a)}`;
    barbs.forEach(([pos, len]) => {
      const x = Math.cos(a) * r * pos;
      const y = Math.sin(a) * r * pos;
      d += `M${at(r * len, a + 0.9, x, y)}L${x.toFixed(1)} ${y.toFixed(1)}L${at(r * len, a - 0.9, x, y)}`;
    });
  }
  return d;
}

const rand = (n) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };

// Far flakes are soft specks, nearer layers are crystals. Each tiled layer is a
// single animation, so dozens of flakes cost next to nothing.
const DEPTHS = [
  { count: 30, r: 1.1, opacity: 0.26, duration: 46000, sway: 6, soft: true },
  { count: 14, r: 4, opacity: 0.38, duration: 31000, sway: 14 },
  { count: 7, r: 6.5, opacity: 0.46, duration: 23000, sway: 22 },
];

const SnowLayer = React.memo(function SnowLayer({ depth, index, color, width, height }) {
  const t = useLoop(depth.duration);
  const flakes = useMemo(() => Array.from({ length: depth.count }, (_, i) => {
    const seed = i + index * 50;
    // Every fourth flake drifts beside its neighbour, forming loose clusters.
    const home = i % 4 === 3 ? seed - 1 : seed;
    const near = home === seed ? 0 : 1;
    return {
      x: rand(home) * width + near * 18,
      y: rand(home + 9) * height + near * 26,
      r: depth.r * (0.7 + rand(seed + 3) * 0.6),
      turn: rand(seed + 5) * 60,
      variant: i,
    };
  }), [depth, index, width, height]);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: t.value * height - height }, { translateX: Math.sin(t.value * Math.PI * 4 + index * 2) * depth.sway }],
  }));
  return (
    <Animated.View style={[{ position: 'absolute', width, height: height * 2, opacity: depth.opacity }, style]}>
      <Svg width={width} height={height * 2}>
        {[0, height].map((offset) => flakes.map((f, i) => (depth.soft ? (
          <Circle key={`${offset}-${i}`} cx={f.x} cy={f.y + offset} r={f.r} fill={color} />
        ) : (
          <Path key={`${offset}-${i}`} d={crystal(f.r, f.variant)} transform={`translate(${f.x} ${f.y + offset}) rotate(${f.turn})`} stroke={color} strokeWidth="0.9" strokeLinecap="round" fill="none" />
        ))))}
      </Svg>
    </Animated.View>
  );
});

// A few large flakes in front, each turning and swaying on its own path.
const Drifter = React.memo(function Drifter({ i, color, width, height }) {
  const t = useLoop(15000 + i * 3300);
  const r = 8 + (i % 3) * 2;
  const style = useAnimatedStyle(() => {
    const v = (t.value + i * 0.23) % 1;
    return {
      transform: [
        { translateX: Math.sin(v * Math.PI * (3 + (i % 2))) * (18 + i * 4) + v * 30 },
        { translateY: v * (height + 40) - 20 },
        { rotate: `${v * (i % 2 ? 240 : -200)}deg` },
      ],
    };
  });
  return (
    <Animated.View style={[{ position: 'absolute', left: rand(i + 70) * (width - 60), opacity: 0.34 }, style]}>
      <Svg width={r * 2 + 2} height={r * 2 + 2}>
        <Path d={crystal(r, i)} transform={`translate(${r + 1} ${r + 1})`} stroke={color} strokeWidth="1.1" strokeLinecap="round" fill="none" />
      </Svg>
    </Animated.View>
  );
});

export function ForegroundSnow() {
  const { width, height } = useWindowDimensions();
  const p = useFestivePalette();
  const reduced = useReducedMotion();
  const lite = useLiteMode();
  if (reduced || lite) return null;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      {[0, 1, 2].map((i) => <Drifter key={i} i={i} color={p.snow} width={width} height={height} />)}
    </View>
  );
}

// Sits BEHIND the content, so nothing ever covers text or buttons.
export function FestiveBackdrop() {
  const { width, height } = useWindowDimensions();
  const p = useFestivePalette();
  const lite = useLiteMode();
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      <LinearGradient
        colors={[p.winter + (p.dark ? '59' : '33'), p.winter + (p.dark ? '1F' : '12'), 'transparent']}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, height: height * 0.55 }}
      />
      <Svg width={width} height={height * 0.6} style={{ position: 'absolute' }}>
        <Defs>
          <RadialGradient id="warm" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={p.ice} stopOpacity={p.dark ? 0.16 : 0.22} />
            <Stop offset="1" stopColor={p.ice} stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Circle cx={width * 0.85} cy={height * 0.1} r={width * 0.65} fill="url(#warm)" />
      </Svg>
      <LinearGradient colors={['transparent', p.burgundy + (p.dark ? '33' : '14')]} style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: height * 0.35 }} />
      {!lite && DEPTHS.map((d, i) => <SnowLayer key={i} depth={d} index={i} color={p.snow} width={width} height={height} />)}
    </View>
  );
}

// A slim swag of warm lights in its own strip under the header.
export function Garland({ inset = 0 }) {
  const { width } = useWindowDimensions();
  const p = useFestivePalette();
  const t = useLoop(2600, true);
  const a = useAnimatedStyle(() => ({ opacity: 0.55 + t.value * 0.45 }));
  const b = useAnimatedStyle(() => ({ opacity: 1 - t.value * 0.45 }));
  const span = width / 3;
  const wire = [0, 1, 2].map((i) => `M ${i * span} 2 Q ${(i + 0.5) * span} 20 ${(i + 1) * span} 2`).join(' ');
  const bulbs = Array.from({ length: 12 }, (_, i) => {
    const u = ((i % 4) + 0.5) / 4;
    return { x: (Math.floor(i / 4) + u) * span, y: 2 + 36 * u * (1 - u) + 3 };
  });
  const layer = (parity) => (
    <Svg width={width} height={22}>
      {bulbs.filter((_, i) => i % 2 === parity).map((bulb) => (
        <React.Fragment key={bulb.x}>
          <Circle cx={bulb.x} cy={bulb.y} r="6" fill={p.gold} opacity="0.18" />
          <Circle cx={bulb.x} cy={bulb.y} r="2.4" fill={p.gold} />
        </React.Fragment>
      ))}
    </Svg>
  );
  return (
    <View pointerEvents="none" style={{ height: 22, marginHorizontal: -inset }}>
      <Svg width={width} height={22} style={StyleSheet.absoluteFill}>
        <Path d={wire} stroke={p.gold} strokeOpacity="0.35" strokeWidth="1" fill="none" />
      </Svg>
      <Animated.View style={[StyleSheet.absoluteFill, a]}>{layer(0)}</Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, b]}>{layer(1)}</Animated.View>
    </View>
  );
}

// Seasonal separator: two hairlines meeting at a six-point snowflake.
export function Flourish({ style }) {
  const p = useFestivePalette();
  const line = { flex: 1, height: StyleSheet.hairlineWidth };
  return (
    <View pointerEvents="none" style={[{ flexDirection: 'row', alignItems: 'center', gap: 12 }, style]}>
      <LinearGradient colors={['transparent', p.ice]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={line} />
      <Svg width={14} height={14} viewBox="0 0 14 14">
        <Path d="M7 1V13 M1.8 4L12.2 10 M1.8 10L12.2 4 M5.5 2L7 3.5L8.5 2 M5.5 12L7 10.5L8.5 12" stroke={p.ice} strokeWidth="1" strokeLinecap="round" fill="none" />
      </Svg>
      <LinearGradient colors={[p.ice, 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={line} />
    </View>
  );
}

// Snow that has settled along the top edge: thick near the corners, thin and
// patchy in between. `seed` keeps every surface different.
function drift(w, radius, depth, seed) {
  const start = Math.min(radius * 0.45, 14);
  const end = w - start;
  const steps = Math.max(4, Math.round((end - start) / 26));
  const step = (end - start) / steps;
  let d = `M${start} 4 Q${start + 6} 0.5 ${start + 14} 1 L${end - 14} 1 Q${end - 6} 0.5 ${end} 4`;
  for (let i = steps; i > 0; i -= 1) {
    const edge = Math.abs((i - 0.5) / steps - 0.5) * 2;
    const thick = rand(seed + i) < 0.3 ? 0.25 : 0.35 + rand(seed + i * 3) * 0.4 + edge * edge * 0.5;
    const x = start + (i - 1) * step;
    d += ` Q${(x + step * (0.3 + rand(seed + i * 7) * 0.4)).toFixed(1)} ${(2 + depth * thick).toFixed(1)} ${x.toFixed(1)} ${(1.5 + depth * 0.2 * rand(seed + i * 11)).toFixed(1)}`;
  }
  return `${d} Z`;
}

// Fern-like frost creeping in from a corner: a few uneven needles with barbs.
function fern(x, y, dx, dy, size, seed) {
  let d = '';
  for (let k = 0; k < 5; k += 1) {
    const a = 0.1 + k * 0.34 + rand(seed + k) * 0.2;
    const len = size * (0.45 + rand(seed + k * 5) * 0.55);
    const point = (dist, ang) => [x + dx * Math.cos(ang) * dist, y + dy * Math.sin(ang) * dist];
    const tip = point(len, a);
    d += `M${x} ${y}L${tip[0].toFixed(1)} ${tip[1].toFixed(1)}`;
    [0.45, 0.72].forEach((pos, j) => {
      const [bx, by] = point(len * pos, a);
      const side = point(len * 0.24, a + (j ? -0.8 : 0.8));
      d += `M${bx.toFixed(1)} ${by.toFixed(1)}l${(side[0] - x).toFixed(1)} ${(side[1] - y).toFixed(1)}`;
    });
  }
  return d;
}

function RestingFlake({ x, color }) {
  const active = useAppActive();
  const reduced = useReducedMotion();
  const t = useSharedValue(0);
  useEffect(() => {
    if (!active || reduced) return undefined;
    t.value = withRepeat(withSequence(
      withDelay(3500, withTiming(1, { duration: 900 })),
      withDelay(2200, withTiming(0, { duration: 1600 })),
    ), -1);
    return () => cancelAnimation(t);
  }, [active, reduced]);
  const style = useAnimatedStyle(() => ({ opacity: t.value * 0.9, transform: [{ scale: 0.5 + t.value * 0.5 }] }));
  return (
    <Animated.View style={[{ position: 'absolute', left: x, top: 1 }, style]}>
      <Svg width={14} height={14}>
        <Path d={crystal(6, 1)} transform="translate(7 7)" stroke={color} strokeWidth="0.9" fill="none" />
      </Svg>
    </Animated.View>
  );
}

// Drop inside any surface to weather it. Renders nothing when the event is off,
// never takes touches, and only redraws when the surface changes size.
export const Frosted = React.memo(function Frosted({ radius = 16, depth = 7, seed = 1, rest = false }) {
  const on = useFrostlight();
  const lite = useLiteMode();
  return on && !lite ? <FrostLayer radius={radius} depth={depth} seed={seed} rest={rest} /> : null;
});

function FrostLayer({ radius, depth, seed, rest }) {
  const p = useFestivePalette();
  const [size, setSize] = useState(null);
  const paths = useMemo(() => {
    if (!size) return null;
    const { w, h } = size;
    const r = Math.min(radius, h / 2);
    const inset = r * 0.3;
    const reach = Math.min(22, h * 0.42);
    const left = rand(seed) > 0.5;
    return {
      snow: drift(w, r, depth, seed),
      frost: fern(left ? inset : w - inset, inset, left ? 1 : -1, 1, reach, seed)
        + fern(left ? w - inset : inset, h - inset, left ? -1 : 1, -1, reach * 0.6, seed + 40),
    };
  }, [size, radius, depth, seed]);
  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        setSize((prev) => (prev && prev.w === width && prev.h === height ? prev : { w: width, h: height }));
      }}
    >
      <LinearGradient colors={[p.ice + '1F', 'transparent', 'transparent', p.ice + '0D']} locations={[0, 0.35, 0.75, 1]} style={[StyleSheet.absoluteFill, { borderRadius: radius }]} />
      {paths ? (
        <>
          <Svg width={size.w} height={size.h} style={{ position: 'absolute', top: 0 }}>
            <Path d={paths.frost} stroke={p.ice} strokeOpacity="0.38" strokeWidth="0.7" strokeLinecap="round" fill="none" />
          </Svg>
          <Svg width={size.w} height={depth * 2 + 6} style={{ position: 'absolute', top: -2 }}>
            <Path d={paths.snow} fill={p.dark ? '#E6F1FA' : '#FFFFFF'} fillOpacity="0.93" stroke={p.ice} strokeOpacity="0.6" strokeWidth="0.6" />
          </Svg>
          {rest ? <RestingFlake x={size.w * 0.68} color={p.ice} /> : null}
        </>
      ) : null}
    </View>
  );
}

// A brief cold bloom under the finger. Purely visual: it only listens to the
// raw touch events, so the wrapped control behaves exactly as before.
export function IcyTouch({ radius = 16, children }) {
  const on = useFrostlight();
  const glow = useSharedValue(0);
  const style = useAnimatedStyle(() => ({ opacity: glow.value }));
  const fade = () => { glow.value = withTiming(0, { duration: 320 }); };
  return (
    <View
      onTouchStart={on ? () => { glow.value = withTiming(1, { duration: 90 }); } : undefined}
      onTouchEnd={on ? fade : undefined}
      onTouchCancel={on ? fade : undefined}
    >
      {children}
      {on ? <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, backgroundColor: 'rgba(191,224,250,0.14)' }, style]} /> : null}
    </View>
  );
}
