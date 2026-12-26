import React, { useEffect } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import Animated, { useSharedValue, useAnimatedStyle, withRepeat, withTiming, withDelay, Easing } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Polygon } from 'react-native-svg';
import * as Icons from 'lucide-react-native';
import { Lock } from 'lucide-react-native';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';

// Rarity is a fixed color language across every one of the app's palettes
// (not theme-adaptive) — Legendary is always red/gold specifically so it
// reads as "the top tier" unambiguously, the same way it would in any
// other badge system, rather than shifting with whatever palette someone
// has picked. Rare uses the bronze/clay tone (rather than plain gray, which
// reads as "no color at all") so it doesn't feel like an empty/disabled
// state — Common stays a cooler, plainer blue precisely so it reads as a
// step down from Rare's bronze, not a competing highlight.
const RARITY = {
  common: { c1: '#5CC8FF', c2: '#2F84C9', glow: 'rgba(92,200,255,0.5)', label: '#8FDCFF', name: 'Common' },
  rare: { c1: '#B08D57', c2: '#6B4F2A', glow: 'rgba(176,141,87,0.32)', label: '#D2B48C', name: 'Rare' },
  epic: { c1: '#C77CFF', c2: '#7E3FC9', glow: 'rgba(199,124,255,0.6)', label: '#DBAEFF', name: 'Epic' },
  legendary: { c1: '#FF4C4C', c2: '#A80F1E', rim: '#FFD37A', glow: 'rgba(255,76,76,0.7)', label: '#FFC9A8', name: 'Legendary' },
};

const SIZE_PRESETS = {
  xs: { inner: 24, ring: 29 },   // legacy compact size — no longer used on Profile (see 'featured'), kept for any older reference
  featured: { inner: 36, ring: 50 }, // Profile's featured row — 4 across
  sm: { inner: 32, ring: 45 },
  md: { inner: 45, ring: 70 },   // full Badges screen grid — ~30% smaller than the previous pass, with shorter spikes (see starSize/innerR below) so the star fits well inside `ring` with real margin, not just a scaled-down clip risk
  lg: { inner: 60, ring: 92 },   // unlock celebration modal
  xl: { inner: 260, ring: 340 }, // share-card image (captured at 1080x1920, not on-screen) — separate context, left at hero scale
};

function starPoints(cx, cy, spikes, outerR, innerR) {
  const pts = [];
  const step = Math.PI / spikes;
  let rot = -Math.PI / 2;
  for (let i = 0; i < spikes; i++) {
    pts.push(`${cx + Math.cos(rot) * outerR},${cy + Math.sin(rot) * outerR}`);
    rot += step;
    pts.push(`${cx + Math.cos(rot) * innerR},${cy + Math.sin(rot) * innerR}`);
    rot += step;
  }
  return pts.join(' ');
}

// The one structural (not just color) escalation left: Epic and Legendary
// get a spiked star behind the medal, Common/Rare stay a plain circle.
// Fewer, bolder points + a defining stroke — chunky and crisp rather than
// a jagged gear, which is what a high spike-count with a flat fill reads
// as at this size.
function SpikeStar({ size, spikes, color, colorDark }) {
  const cx = size / 2, cy = size / 2;
  const outerR = size / 2 - 6;
  const innerR = size * 0.68;
  return (
    <Svg width={size} height={size}>
      <Polygon
        points={starPoints(cx, cy, spikes, outerR, innerR)}
        fill={color}
        stroke={colorDark}
        strokeWidth={1}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

// Ring showing progress toward a locked badge (e.g. "8/10 genres").
function ProgressRing({ size, progress, color }) {
  const r = size / 2 - 3;
  const c = 2 * Math.PI * r;
  return (
    <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
      <Circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(150,140,160,0.18)" strokeWidth={3} fill="none" />
      <Circle
        cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={3} fill="none"
        strokeLinecap="round"
        strokeDasharray={`${c}, ${c}`}
        strokeDashoffset={c * (1 - progress)}
        rotation="-90"
        origin={`${size / 2}, ${size / 2}`}
      />
    </Svg>
  );
}

// Legendary's one extra structural flourish — a gleaming gold arc along
// the bottom of the medal's own rim, like the base of a trophy, plus a
// small gem sitting right on that rim. Both live entirely within the
// medal's existing circular footprint rather than hanging below it as a
// separate attached piece — replaces the earlier ribbon-tail, which read
// as a disconnected UI element rather than part of the medal itself.
function LegendaryBase({ size, gold }) {
  const r = size / 2 - 1;
  const c = 2 * Math.PI * r;
  const arcDeg = 110; // total visible arc, centered on the bottom of the circle
  const dash = c * (arcDeg / 360);
  const gap = c - dash;
  const centerOffset = c * ((arcDeg / 2) / 360);
  return (
    <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
      <Circle
        cx={size / 2} cy={size / 2} r={r}
        stroke={gold} strokeWidth={size * 0.045} fill="none"
        strokeDasharray={`${dash}, ${gap}`}
        strokeDashoffset={centerOffset}
        strokeLinecap="round"
        rotation="90"
        origin={`${size / 2}, ${size / 2}`}
      />
    </Svg>
  );
}

function RimGem({ size, gold }) {
  const cx = size / 2;
  const cy = size - size * 0.03;
  const s = size * 0.075;
  return (
    <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
      <Polygon
        points={`${cx},${cy - s} ${cx + s},${cy} ${cx},${cy + s} ${cx - s},${cy}`}
        fill={gold}
        stroke="#FFF3D6"
        strokeWidth={0.75}
      />
    </Svg>
  );
}

// Reliable one-directional sweep: travels diagonally from the top-left to
// the bottom-right, then SNAPS back to the start and plays again — no
// ping-pong. A single progress value drives both X and Y together so the
// band actually moves along the diagonal rather than just being a
// diagonally-tinted gradient sliding horizontally. Built on raw
// Reanimated rather than a higher-level animation helper specifically so
// `reverse: false` is guaranteed rather than assumed.
//
// Shared by Legendary and Epic, tuned differently per rarity (see the two
// call sites below) so Epic reads as premium without matching Legendary's
// brighter, faster sweep — the rarities stay visually ordered.
function ShineSweep({ inner, peakOpacity = 0.6, durationMs = 2200 }) {
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.value = withRepeat(
      withTiming(1, { duration: durationMs, easing: Easing.linear }),
      -1,    // infinite
      false, // do NOT alternate direction — restart from the beginning each cycle
    );
  }, [inner, durationMs]);
  const span = inner * 1.5;
  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: -span + progress.value * span * 2 },
      { translateY: -span + progress.value * span * 2 },
    ],
  }));

  return (
    <Animated.View style={[StyleSheet.absoluteFill, style]}>
      <LinearGradient
        colors={['transparent', `rgba(255,255,255,${peakOpacity})`, 'transparent']}
        start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
    </Animated.View>
  );
}

// Epic's signature effect — a slow "breathing" halo instead of Legendary's
// static glow, so an unlocked Epic badge reads as quietly alive rather
// than just a bigger colored blob. Opacity/scale only (no layout-affecting
// properties), so it never causes reflow or clipping in a badge grid.
function EpicPulseGlow({ size, color }) {
  const pulse = useSharedValue(0);
  useEffect(() => {
    pulse.value = withRepeat(
      withTiming(1, { duration: 1500, easing: Easing.inOut(Easing.quad) }),
      -1,
      true, // ping-pong — a breathing glow reverses smoothly, it doesn't snap
    );
  }, [size]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.45 + pulse.value * 0.4,
    transform: [{ scale: 1 + pulse.value * 0.12 }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: 'absolute', width: size, height: size, borderRadius: 999, backgroundColor: color }, style]}
    />
  );
}

// A single soft twinkling dot — two of these flank an Epic medallion for a
// touch of "worth grinding for" sparkle without going full particle-system.
// Opacity-only animation, cheap enough for several to run at once in a grid.
function Sparkle({ style, delay = 0, color }) {
  const twinkle = useSharedValue(0);
  useEffect(() => {
    twinkle.value = withDelay(delay, withRepeat(
      withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.quad) }),
      -1,
      true,
    ));
  }, [delay]);
  const aStyle = useAnimatedStyle(() => ({ opacity: 0.35 + twinkle.value * 0.65 }));
  return <Animated.View pointerEvents="none" style={[styles.sparkle, style, aStyle, { backgroundColor: color }]} />;
}

// badge: { id, name, rarity, icon, description, unlocked, progress, progressLabel }
// size: 'xs' | 'sm' | 'md' | 'lg'  — showLabel: hide the name/rarity text (used in the compact featured row)
// onPress/onLongPress (if given) are called with the badge itself, i.e.
// onPress(badge) — NOT onPress(). That's what lets a caller pass a single
// stable (useCallback'd) handler shared across every medallion in a grid
// instead of a fresh inline closure per item, which is what actually lets
// React.memo below skip re-rendering medallions untouched by whatever
// caused the parent to re-render.
function BadgeMedallion({ badge, size = 'md', showLabel = true, onPress, onLongPress }) {
  const colors = useThemeColors();
  const r = RARITY[badge.rarity] || RARITY.common;
  const Icon = Icons[badge.icon] || Icons.Award;
  const locked = !badge.unlocked;
  const isEpic = badge.rarity === 'epic';
  const isLegendary = badge.rarity === 'legendary';
  const hasStar = isEpic || isLegendary;

  const { inner, ring: outer } = SIZE_PRESETS[size] || SIZE_PRESETS.md;
  // Every rarity's PAINTED footprint is now the same diameter (`inner`) —
  // Epic/Legendary's star used to extend well past it (1.25x), which made
  // higher rarities visually bulge bigger than Common/Rare's plain circle
  // even though the invisible container (`outer`/`colWidth`) was always
  // identical. The star shape/color/glow still fully distinguish rarity;
  // only its outer size no longer does.
  const starSize = inner;
  const iconSize = locked ? inner * 0.36 : hasStar ? inner * 0.48 : inner * 0.42;
  const colWidth = size === 'featured' ? 66 : size === 'xl' ? 340 : 88;
  const rimColor = isLegendary ? r.rim : r.c1;

  const Wrapper = onPress || onLongPress ? TouchableOpacity : View;
  const handlePress = onPress ? () => onPress(badge) : undefined;
  const handleLongPress = onLongPress ? () => onLongPress(badge) : undefined;

  return (
    <Wrapper activeOpacity={onPress || onLongPress ? 0.8 : 1} onPress={handlePress} onLongPress={handleLongPress} delayLongPress={350} style={{ alignItems: 'center', width: colWidth }}>
      <View style={{ width: outer, height: outer, alignItems: 'center', justifyContent: 'center' }}>

        {hasStar && !locked && (
          <View
            style={{
              position: 'absolute', width: starSize, height: starSize,
              // Explicit top/left instead of alignItems-based centering —
              // this is the third pass at this bug, so rather than trust
              // another layer of Yoga's absolute+alignItems resolution
              // (which is what the previous two attempts relied on and
              // apparently still wasn't enough), this pins the exact pixel
              // position directly. No ambiguity left for anything to
              // round differently than expected.
              top: (outer - starSize) / 2, left: (outer - starSize) / 2,
            }}
          >
            <SpikeStar size={starSize} spikes={isLegendary ? 12 : 10} color={r.c1} colorDark={r.c2} />
          </View>
        )}

        {locked && badge.progress != null && badge.progress > 0 && (
          <ProgressRing size={outer} progress={badge.progress} color={r.c1} />
        )}

        {!locked && isEpic ? (
          <EpicPulseGlow size={inner - 8} color={r.glow} />
        ) : !locked ? (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute', width: inner - 8, height: inner - 8, borderRadius: 999,
              backgroundColor: r.glow, opacity: 0.7,
            }}
          />
        ) : null}

        {isEpic && !locked && (
          <>
            <Sparkle
              color={r.c1}
              delay={0}
              style={{ top: outer * 0.06, right: outer * 0.12, width: 5, height: 5 }}
            />
            <Sparkle
              color={r.c1}
              delay={550}
              style={{ bottom: outer * 0.16, left: outer * 0.08, width: 4, height: 4 }}
            />
          </>
        )}

        <View style={{ width: inner, height: inner, borderRadius: 999, overflow: 'hidden' }}>
          <LinearGradient
            colors={locked ? ['#241a28', '#17111b'] : [r.c1, r.c2]}
            start={{ x: 0.2, y: 0 }}
            end={{ x: 0.8, y: 1 }}
            style={[
              styles.face,
              { width: inner, height: inner, borderWidth: inner * 0.045, borderColor: locked ? 'rgba(150,140,160,0.25)' : rimColor },
            ]}
          >
            {isLegendary && !locked && <ShineSweep inner={inner} peakOpacity={0.6} durationMs={2200} />}
            {isEpic && !locked && <ShineSweep inner={inner} peakOpacity={0.32} durationMs={3400} />}
            {isEpic && !locked && (
              <LinearGradient
                pointerEvents="none"
                colors={['rgba(255,255,255,0.32)', 'rgba(255,255,255,0)']}
                start={{ x: 0.25, y: 0 }} end={{ x: 0.65, y: 0.55 }}
                style={StyleSheet.absoluteFill}
              />
            )}
            <Icon size={iconSize} color={locked ? 'rgba(150,140,160,0.6)' : '#170D12'} strokeWidth={2.2} />
          </LinearGradient>
        </View>

        {isLegendary && !locked && (
          <View
            pointerEvents="none"
            style={{ position: 'absolute', width: inner, height: inner, top: (outer - inner) / 2, left: (outer - inner) / 2 }}
          >
            <LegendaryBase size={inner} gold={r.rim} />
            <RimGem size={inner} gold={r.rim} />
          </View>
        )}

        {locked && (
          <View style={[styles.lockBubble, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Lock size={inner * 0.16} color={colors.textSecondary} />
          </View>
        )}
      </View>

      {showLabel && (
        <>
          <Text
            numberOfLines={size === 'xs' ? 1 : 2}
            style={{
              color: locked ? colors.textSecondary : colors.text,
              fontSize: size === 'xs' ? 10 : 12, fontFamily: 'Nunito-Bold', textAlign: 'center',
              marginTop: 6, lineHeight: size === 'xs' ? 12 : 15,
            }}
          >
            {!locked && badge.isProgressive && badge.levelLabel ? badge.levelLabel : badge.name}
          </Text>
          {size !== 'xs' && (
            <Text style={{ color: locked ? colors.textSecondary : r.label, ...TYPOGRAPHY.tiny, letterSpacing: 0.5, textTransform: 'uppercase', marginTop: 2 }}>
              {locked && badge.progressLabel ? badge.progressLabel : r.name}
            </Text>
          )}
        </>
      )}
    </Wrapper>
  );
}

const styles = StyleSheet.create({
  face: { borderRadius: 999, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  lockBubble: {
    position: 'absolute', bottom: -1, right: -1, width: 20, height: 20, borderRadius: 999,
    alignItems: 'center', justifyContent: 'center', borderWidth: 1,
  },
  sparkle: { position: 'absolute', borderRadius: 999 },
});

// Memoized: badge grids (Badges screen, up to ~45 items, several
// continuously animating) re-render their parent on every unrelated state
// change (toggling a filter tab, featuring/unfeaturing a different badge,
// opening a detail sheet, ...). Without this, EVERY visible medallion —
// including its Reanimated shine-sweep/pulse-glow/sparkle loops — was
// re-running its render function on each of those, which is the real
// source of the screen feeling laggy on a big badge collection. Shallow
// prop comparison works correctly here specifically because `badge` object
// references are stable between renders (see BadgesScreen's useMemo'd
// filtered/unlocked arrays) and onPress/onLongPress are now stable
// (badge-currying moved inside this component, see handlePress above) —
// neither used to be true.
export default React.memo(BadgeMedallion);
