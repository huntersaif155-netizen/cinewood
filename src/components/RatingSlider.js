import React, { useRef, useState } from 'react';
import { View, Text, PanResponder, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { colors, gradients, spacing, radius, typography } from '../theme/theme';

const MIN = 1.0;
const MAX = 10.0;
const STEP = 0.1;
const THUMB_SIZE = 30;
const TRACK_H = 6;
const CONTAINER_H = 56;

function snap(raw) {
  const v = Math.round(raw / STEP) * STEP;
  return parseFloat(Math.max(MIN, Math.min(MAX, v)).toFixed(1));
}

export function getRatingLabel(val) {
  if (val < 2.0) return '💀 Awful';
  if (val < 4.0) return '😕 Bad';
  if (val < 6.0) return '😐 Okay';
  if (val < 7.5) return '👍 Good';
  if (val < 8.5) return '🔥 Great';
  if (val < 9.5) return '⭐ Amazing';
  return '👑 Masterpiece';
}

export default function RatingSlider({ value = 5.0, onChange }) {
  const [containerW, setContainerW] = useState(1);
  const [current, setCurrent] = useState(value);
  const lastWhole = useRef(Math.floor(value));
  const containerRef = useRef(null);
  const containerPageX = useRef(0);
  const containerWRef = useRef(1); // ref copy so PanResponder always reads the latest width

  const fraction = (current - MIN) / (MAX - MIN);
  const thumbCenter = fraction * containerW;
  const thumbLeft = Math.max(0, Math.min(containerW - THUMB_SIZE, thumbCenter - THUMB_SIZE / 2));
  const fillPct = (thumbCenter / Math.max(containerW, 1)) * 100;

  const fromPageX = (pageX) => {
    const x = pageX - containerPageX.current;
    const frac = Math.max(0, Math.min(1, x / Math.max(containerWRef.current, 1)));
    return snap(MIN + frac * (MAX - MIN));
  };

  const update = (v) => {
    const w = Math.floor(v);
    if (w !== lastWhole.current) {
      lastWhole.current = w;
      try { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); } catch (_) {}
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
        update(fromPageX(e.nativeEvent.pageX));
      },
      onPanResponderMove: (e, gs) => {
        update(fromPageX(gs.moveX));
      },
    })
  ).current;

  return (
    <View>
      <Text style={styles.bigNumber}>{current.toFixed(1)}</Text>
      <Text style={styles.label}>{getRatingLabel(current)}</Text>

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
        <View style={styles.track}>
          <LinearGradient
            colors={gradients.blueButton}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={[styles.fill, { width: `${fillPct}%` }]}
          />
        </View>

        <View style={[styles.thumbWrapper, { left: thumbLeft }]}>
          <LinearGradient colors={gradients.fab} style={styles.thumb} />
        </View>
      </View>

      <View style={styles.rangeRow}>
        <Text style={styles.rangeText}>1.0</Text>
        <Text style={styles.rangeText}>10.0</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bigNumber: {
    fontSize: 72,
    fontWeight: '800',
    color: colors.accentBlue,
    textAlign: 'center',
    letterSpacing: -2,
    marginBottom: 2,
  },
  label: {
    fontSize: 18,
    fontWeight: '600',
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: spacing.lg,
  },
  sliderContainer: {
    height: CONTAINER_H,
    justifyContent: 'center',
  },
  track: {
    height: TRACK_H,
    backgroundColor: colors.border,
    borderRadius: TRACK_H / 2,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: TRACK_H / 2,
  },
  thumbWrapper: {
    position: 'absolute',
    top: (CONTAINER_H - THUMB_SIZE) / 2,
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: THUMB_SIZE / 2,
    shadowColor: colors.accentBlue,
    shadowOpacity: 0.7,
    shadowRadius: 10,
    elevation: 6,
  },
  thumb: {
    flex: 1,
    borderRadius: THUMB_SIZE / 2,
  },
  rangeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: spacing.xs,
  },
  rangeText: {
    fontSize: 12,
    color: colors.textSecondary,
  },
});