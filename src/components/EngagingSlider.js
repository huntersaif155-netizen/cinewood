import React, { useRef, useState } from 'react';
import { View, Text, PanResponder, StyleSheet, Animated } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Sparkles } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';

const THUMB_SIZE = 36;
const TRACK_H = 10;
const CONTAINER_H = 60;

// Red → orange → yellow → green → violet. Shared by both sliders so rating
// and recommend-% feel like the same "fun" system instead of two different UIs.
const COLOR_STOPS = ['#FF5C5C', '#FF9F43', '#FFD93D', '#6BCB77', '#8C6BFF'];

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
function lerp(a, b, t) { return a + (b - a) * t; }
function colorAt(fraction) {
  const f = Math.max(0, Math.min(1, fraction));
  const segments = COLOR_STOPS.length - 1;
  const segLen = 1 / segments;
  const idx = Math.min(segments - 1, Math.floor(f / segLen));
  const localT = (f - idx * segLen) / segLen;
  const c1 = hexToRgb(COLOR_STOPS[idx]);
  const c2 = hexToRgb(COLOR_STOPS[idx + 1]);
  const r = Math.round(lerp(c1.r, c2.r, localT));
  const g = Math.round(lerp(c1.g, c2.g, localT));
  const b = Math.round(lerp(c1.b, c2.b, localT));
  return `rgb(${r},${g},${b})`;
}
// Mutes the unfilled portion of the rainbow track using the theme's own
// background color (rather than a hardcoded dark rgba), so the "unfilled"
// look stays correct in both light and dark mode.
function hexToRgba(hex, alpha) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

/**
 * A reusable, colorful slider used for both "rate this" (1-10, one decimal)
 * and "how likely to recommend" (0-100%, whole numbers). The track/thumb
 * color and the label both shift live with the value, and the big number
 * pulses on change instead of sitting static.
 */
export default function EngagingSlider({
  value, onChange, min, max, step, decimals = 0, getLabel, icon: Icon = Sparkles,
}) {
  const colors = useThemeColors();
  const [containerW, setContainerW] = useState(1);
  const [current, setCurrent] = useState(value);
  const lastWhole = useRef(Math.floor(value));
  const containerRef = useRef(null);
  const containerPageX = useRef(0);
  const containerWRef = useRef(1);
  const numberScale = useRef(new Animated.Value(1)).current;
  const thumbScale = useRef(new Animated.Value(1)).current;
  const hitMax = useRef(false);

  const fraction = (current - min) / (max - min);
  const thumbCenter = fraction * containerW;
  const thumbLeft = Math.max(0, Math.min(containerW - THUMB_SIZE, thumbCenter - THUMB_SIZE / 2));
  const fillPct = (thumbCenter / Math.max(containerW, 1)) * 100;
  const liveColor = colorAt(fraction);

  const snap = (raw) => {
    const v = Math.round(raw / step) * step;
    const clamped = Math.max(min, Math.min(max, v));
    return decimals > 0 ? parseFloat(clamped.toFixed(decimals)) : Math.round(clamped);
  };

  const fromPageX = (pageX) => {
    const x = pageX - containerPageX.current;
    const frac = Math.max(0, Math.min(1, x / Math.max(containerWRef.current, 1)));
    return snap(min + frac * (max - min));
  };

  const pulseNumber = () => {
    Animated.sequence([
      Animated.spring(numberScale, { toValue: 1.12, useNativeDriver: true, speed: 60, bounciness: 10 }),
      Animated.spring(numberScale, { toValue: 1, useNativeDriver: true, speed: 30, bounciness: 6 }),
    ]).start();
  };

  const update = (v) => {
    const w = Math.floor(v);
    if (w !== lastWhole.current) {
      lastWhole.current = w;
      try { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); } catch (_) {}
      pulseNumber();
    }
    if (v >= max && !hitMax.current) {
      hitMax.current = true;
      try { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); } catch (_) {}
    } else if (v < max) {
      hitMax.current = false;
    }
    setCurrent(v);
    onChange?.(v);
  };

  const measureContainer = () => {
    if (containerRef.current) {
      containerRef.current.measure((x, y, width, height, pageX) => {
        containerPageX.current = pageX;
      });
    }
  };

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => {
        measureContainer();
        Animated.spring(thumbScale, { toValue: 1.2, useNativeDriver: true, speed: 40 }).start();
        update(fromPageX(e.nativeEvent.pageX));
      },
      onPanResponderMove: (e, gs) => {
        update(fromPageX(gs.moveX));
      },
      onPanResponderRelease: () => {
        Animated.spring(thumbScale, { toValue: 1, useNativeDriver: true, speed: 30 }).start();
      },
    })
  ).current;

  const displayValue = decimals > 0 ? current.toFixed(decimals) : `${Math.round(current)}${max === 100 ? '%' : ''}`;

  return (
    <View>
      <Animated.Text style={[styles.bigNumber, { color: liveColor, transform: [{ scale: numberScale }] }]}>
        {displayValue}
      </Animated.Text>
      <Text style={[styles.label, { color: liveColor }]}>{getLabel(current)}</Text>

      <View
        ref={containerRef}
        style={styles.sliderContainer}
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width;
          setContainerW(w);
          containerWRef.current = w;
          measureContainer();
        }}
        {...pan.panHandlers}
      >
        {/* Full-width rainbow track, muted where not yet filled */}
        <View style={[styles.track, { backgroundColor: colors.border }]}>
          <LinearGradient
            colors={COLOR_STOPS}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={StyleSheet.absoluteFill}
          />
          <View style={[styles.mutedOverlay, { left: `${fillPct}%`, backgroundColor: hexToRgba(colors.bg, 0.72) }]} />
        </View>

        <Animated.View
          style={[
            styles.thumbWrapper,
            { left: thumbLeft, shadowColor: liveColor, transform: [{ scale: thumbScale }] },
          ]}
        >
          <View style={[styles.thumb, { backgroundColor: liveColor }]}>
            <Icon size={16} color="#fff" />
          </View>
        </Animated.View>
      </View>

      <View style={styles.rangeRow}>
        <Text style={[styles.rangeText, { color: colors.textSecondary }]}>{decimals > 0 ? min.toFixed(1) : min}</Text>
        <Text style={[styles.rangeText, { color: colors.textSecondary }]}>{decimals > 0 ? max.toFixed(1) : `${max}${max === 100 ? '%' : ''}`}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bigNumber: {
    fontSize: 68,
    fontFamily: 'Fredoka-SemiBold',
    textAlign: 'center',
    letterSpacing: -2,
    marginBottom: 2,
  },
  label: {
    fontSize: 17,
    fontFamily: 'Nunito-Bold',
    textAlign: 'center',
    marginBottom: 24,
  },
  sliderContainer: {
    height: CONTAINER_H,
    justifyContent: 'center',
  },
  track: {
    height: TRACK_H,
    borderRadius: TRACK_H / 2,
    overflow: 'hidden',
  },
  mutedOverlay: {
    position: 'absolute',
    top: 0, bottom: 0, right: 0,
  },
  thumbWrapper: {
    position: 'absolute',
    top: (CONTAINER_H - THUMB_SIZE) / 2,
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: THUMB_SIZE / 2,
    shadowOpacity: 0.85,
    shadowRadius: 12,
    elevation: 8,
  },
  thumb: {
    flex: 1,
    borderRadius: THUMB_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.5)',
  },
  rangeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  rangeText: {
    ...TYPOGRAPHY.caption,
  },
});