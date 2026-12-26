import React, { useRef, useState } from 'react';
import { View, Text, StyleSheet, PanResponder, Animated, Modal, TouchableWithoutFeedback } from 'react-native';
import { BlurView } from 'expo-blur';
import Svg, { Path } from 'react-native-svg';
import { Circle } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';

const BINARY_WHEEL_SIZE = 220;
const PIE_WHEEL_SIZE = 260;
const BALL_SIZE = 60;
const DEADZONE = 28; // how far you must drag before a side/slice "engages"

function polarToCartesian(cx, cy, r, angleRad) {
  return { x: cx + r * Math.cos(angleRad), y: cy + r * Math.sin(angleRad) };
}

function wedgePath(cx, cy, r, startAngle, endAngle) {
  const start = polarToCartesian(cx, cy, r, startAngle);
  const end = polarToCartesian(cx, cy, r, endAngle);
  const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;
  return `M ${cx} ${cy} L ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 1 ${end.x} ${end.y} Z`;
}

// A GTA-style radial selector: touch down anywhere in the wheel, drag toward
// an option to highlight it, lift to confirm. `options` is an array of
// `{ key, label, icon }`, 2 to 4 long.
//
// With exactly 2 options this renders the original left/right split (drag
// left vs. right of center) — used by the "attach content" tap menu, kept
// pixel-for-pixel the same so nothing there regresses. With 3+ options it
// renders true pie-slice wedges via SVG, one slice per option, arranged
// clockwise starting from the top — used by the Minigames picker.
//
// The wheel sits directly on the blurred backdrop with no solid card behind
// it — just the ring, dividers, and the ball, all semi-transparent so the
// blurred chat shows through.
export default function RadialActionWheel({ visible, title, options, onSelect, onClose }) {
  const colors = useThemeColors();
  const n = options.length;
  const isBinary = n === 2;
  const WHEEL_SIZE = isBinary ? BINARY_WHEEL_SIZE : PIE_WHEEL_SIZE;

  const [active, setActive] = useState(null); // drives the highlight render
  const activeRef = useRef(null); // drives the actual selection — PanResponder
  // callbacks are created once and close over stale state, so release must
  // read from a ref, not the `active` state variable, or the drag would
  // visually highlight an option but never actually select anything.
  const wheelRef = useRef(null);
  const centerX = useRef(0);
  const centerY = useRef(0);
  const ballScale = useRef(new Animated.Value(1)).current;

  const setBoth = (val) => {
    activeRef.current = val;
    setActive(val);
  };

  const measureCenter = () => {
    wheelRef.current?.measure((x, y, w, h, pageX, pageY) => {
      centerX.current = pageX + w / 2;
      centerY.current = pageY + h / 2;
    });
  };

  const sliceAngle = (Math.PI * 2) / n;
  // Slice 0 is centered on the top of the circle, slices go clockwise.
  const sliceStart = (i) => -Math.PI / 2 - sliceAngle / 2 + i * sliceAngle;

  const pickFromOffset = (dx, dy) => {
    const dist = Math.hypot(dx, dy);
    if (dist <= DEADZONE) return null;
    if (isBinary) return dx < 0 ? options[0].key : options[1].key;
    const angle = Math.atan2(dy, dx);
    let rel = angle - sliceStart(0);
    rel = ((rel % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const idx = Math.min(n - 1, Math.floor(rel / sliceAngle));
    return options[idx]?.key ?? null;
  };

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        measureCenter();
        Animated.spring(ballScale, { toValue: 1.15, useNativeDriver: true, speed: 40 }).start();
      },
      onPanResponderMove: (e) => {
        const dx = e.nativeEvent.pageX - centerX.current;
        const dy = e.nativeEvent.pageY - centerY.current;
        const next = pickFromOffset(dx, dy);
        if (activeRef.current !== next) {
          Haptics.selectionAsync();
          setBoth(next);
        }
      },
      onPanResponderRelease: () => {
        Animated.spring(ballScale, { toValue: 1, useNativeDriver: true, speed: 30 }).start();
        const selected = activeRef.current;
        setBoth(null);
        if (selected) {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          onSelect(selected);
        }
        onClose();
      },
      onPanResponderTerminate: () => {
        Animated.spring(ballScale, { toValue: 1, useNativeDriver: true, speed: 30 }).start();
        setBoth(null);
      },
    })
  ).current;

  const cx = WHEEL_SIZE / 2;
  const cy = WHEEL_SIZE / 2;
  const r = WHEEL_SIZE / 2;
  const labelRadius = r * 0.64;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={StyleSheet.absoluteFill}>
          <BlurView intensity={70} tint="dark" style={StyleSheet.absoluteFill} />
          <View style={styles.centerWrap}>
            <TouchableWithoutFeedback>
              <View style={styles.content}>
                <Text style={styles.title} numberOfLines={1}>{title}</Text>

                <View
                  ref={wheelRef}
                  style={[styles.wheel, { width: WHEEL_SIZE, height: WHEEL_SIZE, borderRadius: WHEEL_SIZE / 2 }]}
                  onLayout={measureCenter}
                  {...pan.panHandlers}
                >
                  {isBinary ? (
                    <>
                      <View style={[styles.half, styles.halfLeft, active === options[0].key && styles.halfActive]}>
                        {React.createElement(options[0].icon, {
                          size: 22,
                          color: active === options[0].key ? '#fff' : 'rgba(255,255,255,0.75)',
                        })}
                        <Text style={[styles.optionLabel, active === options[0].key && styles.optionLabelActive]}>
                          {options[0].label}
                        </Text>
                      </View>
                      <View style={[styles.half, styles.halfRight, active === options[1].key && styles.halfActive]}>
                        {React.createElement(options[1].icon, {
                          size: 22,
                          color: active === options[1].key ? '#fff' : 'rgba(255,255,255,0.75)',
                        })}
                        <Text style={[styles.optionLabel, active === options[1].key && styles.optionLabelActive]}>
                          {options[1].label}
                        </Text>
                      </View>
                      <View style={styles.divider} />
                    </>
                  ) : (
                    <>
                      <Svg width={WHEEL_SIZE} height={WHEEL_SIZE} style={StyleSheet.absoluteFill}>
                        {options.map((opt, i) => (
                          <Path
                            key={opt.key}
                            d={wedgePath(cx, cy, r - 1.5, sliceStart(i), sliceStart(i) + sliceAngle)}
                            fill={active === opt.key ? 'rgba(37,99,235,0.32)' : 'rgba(20,24,34,0.35)'}
                            stroke="rgba(255,255,255,0.28)"
                            strokeWidth={1}
                          />
                        ))}
                      </Svg>
                      {options.map((opt, i) => {
                        const mid = sliceStart(i) + sliceAngle / 2;
                        const pos = polarToCartesian(cx, cy, labelRadius, mid);
                        const isActive = active === opt.key;
                        return (
                          <View
                            key={opt.key}
                            pointerEvents="none"
                            style={[styles.sliceLabel, { left: pos.x - 36, top: pos.y - 26 }]}
                          >
                            {React.createElement(opt.icon, { size: 20, color: isActive ? '#fff' : 'rgba(255,255,255,0.75)' })}
                            <Text
                              style={[styles.optionLabel, styles.sliceLabelText, isActive && styles.optionLabelActive]}
                              numberOfLines={2}
                            >
                              {opt.label}
                            </Text>
                          </View>
                        );
                      })}
                    </>
                  )}

                  <Animated.View
                    pointerEvents="none"
                    style={[
                      styles.ball,
                      { transform: [{ scale: ballScale }] },
                      active && { backgroundColor: `${colors.primary}8C`, borderColor: colors.primary },
                    ]}
                  >
                    <Circle size={20} color="#fff" fill="#fff" />
                  </Animated.View>
                </View>

                <Text style={styles.hint}>{isBinary ? 'Drag to a side, then let go' : 'Drag to an option, then let go'}</Text>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
}

const styles = StyleSheet.create({
  centerWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { alignItems: 'center' },
  title: {
    ...TYPOGRAPHY.headingSmall, color: '#fff',
    marginBottom: 24, maxWidth: PIE_WHEEL_SIZE + 60, textAlign: 'center',
  },
  wheel: {
    flexDirection: 'row', overflow: 'hidden', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.4)',
    backgroundColor: 'rgba(20,24,34,0.35)',
  },
  half: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6 },
  halfLeft: { paddingRight: BALL_SIZE / 2 },
  halfRight: { paddingLeft: BALL_SIZE / 2 },
  halfActive: { backgroundColor: 'rgba(37,99,235,0.28)' },
  divider: { position: 'absolute', left: '50%', top: 0, bottom: 0, width: 1, backgroundColor: 'rgba(255,255,255,0.35)' },
  optionLabel: { color: 'rgba(255,255,255,0.75)', fontSize: 12, fontWeight: '700' },
  optionLabelActive: { color: '#fff' },
  sliceLabel: { position: 'absolute', width: 72, alignItems: 'center', gap: 4 },
  sliceLabelText: { textAlign: 'center', fontSize: 11, lineHeight: 14 },
  ball: {
    position: 'absolute', width: BALL_SIZE, height: BALL_SIZE, borderRadius: BALL_SIZE / 2,
    left: '50%', top: '50%', marginLeft: -BALL_SIZE / 2, marginTop: -BALL_SIZE / 2,
    backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center',
    borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.5)',
  },
  hint: { color: 'rgba(255,255,255,0.6)', fontSize: 11, marginTop: 16, fontFamily: 'Nunito' },
});
