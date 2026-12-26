import React, { useRef } from 'react';
import { View, Animated, PanResponder } from 'react-native';
import { LIGHTBOX_WIDTH, LIGHTBOX_HEIGHT } from './constants';

// ─── Lightbox page (single photo, pinch/pan zoom) ────────────────────────────
// Replaces react-native-image-zoom-viewer, which has a known crash on newer
// React Native versions ("_this.props.onScroll is not a function" — an
// internal bug in that library's own ScrollView usage, not something
// fixable from our side). This is a from-scratch implementation using only
// core React Native (PanResponder + Animated), so there's no third-party
// gallery library left in the dependency tree at all.
//
// Pinch (two fingers) scales the image; a single finger pans it around once
// zoomed in; a double-tap toggles between fit and ~2.5x zoom. Swiping
// between photos is handled by the pagingEnabled ScrollView in the Modal
// that renders this (in index.js), not by this component — this only ever
// reacts to a *second* finger or to a drag while already zoomed in, so it
// never fights that ScrollView's own paging gesture at 1x zoom.
const LightboxPage = React.memo(function LightboxPage({ uri, onZoomChange }) {
  const scale = useRef(new Animated.Value(1)).current;
  const translateX = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(0)).current;
  const scaleRef = useRef(1);
  const translateRef = useRef({ x: 0, y: 0 });
  const pinchStartDistance = useRef(null);
  const pinchStartScale = useRef(1);
  const lastTapAt = useRef(0);

  const setZoomed = (zoomed) => onZoomChange?.(zoomed);

  const animateTo = (nextScale, nextX, nextY) => {
    scaleRef.current = nextScale;
    translateRef.current = { x: nextX, y: nextY };
    Animated.parallel([
      Animated.spring(scale, { toValue: nextScale, useNativeDriver: true, speed: 20, bounciness: 6 }),
      Animated.spring(translateX, { toValue: nextX, useNativeDriver: true, speed: 20, bounciness: 6 }),
      Animated.spring(translateY, { toValue: nextY, useNativeDriver: true, speed: 20, bounciness: 6 }),
    ]).start();
    setZoomed(nextScale > 1.01);
  };

  const panResponder = useRef(
    PanResponder.create({
      // Was `() => true` — claiming the responder on touch-*start* meant a
      // single finger touching down was grabbed by this component before
      // any movement happened, so the parent pagingEnabled ScrollView never
      // got a chance to recognize a one-finger swipe at all (hence needing
      // two fingers to page between photos). Returning false here lets the
      // touch start unclaimed; onMoveShouldSetPanResponder below still gets
      // asked continuously as the finger(s) move, so a second finger
      // (pinch) or a drag while already zoomed in still gets claimed —
      // just no longer at the cost of single-finger swipes.
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gesture) =>
        gesture.numberActiveTouches === 2 ||
        (scaleRef.current > 1.01 && (Math.abs(gesture.dx) > 3 || Math.abs(gesture.dy) > 3)),
      onPanResponderGrant: () => { pinchStartDistance.current = null; },
      onPanResponderMove: (evt, gesture) => {
        const touches = evt.nativeEvent.touches;
        if (touches.length === 2) {
          const [a, b] = touches;
          const distance = Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY);
          if (pinchStartDistance.current == null) {
            pinchStartDistance.current = distance;
            pinchStartScale.current = scaleRef.current;
            return;
          }
          const next = Math.min(4, Math.max(1, pinchStartScale.current * (distance / pinchStartDistance.current)));
          scale.setValue(next);
          setZoomed(next > 1.01);
        } else if (touches.length === 1 && scaleRef.current > 1.01) {
          translateX.setValue(translateRef.current.x + gesture.dx);
          translateY.setValue(translateRef.current.y + gesture.dy);
        }
      },
      onPanResponderRelease: (evt, gesture) => {
        const wasTap = Math.abs(gesture.dx) < 4 && Math.abs(gesture.dy) < 4 && gesture.numberActiveTouches === 0;
        if (pinchStartDistance.current != null) {
          scale.stopAnimation((v) => {
            const clamped = Math.min(4, Math.max(1, v));
            if (clamped <= 1.01) animateTo(1, 0, 0);
            else { scaleRef.current = clamped; scale.setValue(clamped); setZoomed(true); }
          });
        } else if (scaleRef.current > 1.01) {
          translateX.stopAnimation((v) => { translateRef.current.x = v; });
          translateY.stopAnimation((v) => { translateRef.current.y = v; });
        }
        pinchStartDistance.current = null;

        if (wasTap) {
          const now = Date.now();
          if (now - lastTapAt.current < 280) {
            if (scaleRef.current > 1.01) {
              animateTo(1, 0, 0);
            } else {
              // Zoom toward wherever was actually double-tapped, not always
              // the same center point. locationX/Y is the tap position
              // relative to this view; offset from the view's own center,
              // negated, brings that exact point to the middle once scaled
              // (translate is applied before scale in the transform array
              // above, so the value needed here doesn't depend on the
              // target scale itself).
              const { locationX, locationY } = evt.nativeEvent;
              const offsetX = locationX - LIGHTBOX_WIDTH / 2;
              const offsetY = locationY - LIGHTBOX_HEIGHT / 2;
              animateTo(2.5, -offsetX, -offsetY);
            }
          }
          lastTapAt.current = now;
        }
      },
    })
  ).current;

  return (
    <View
      style={{ width: LIGHTBOX_WIDTH, height: LIGHTBOX_HEIGHT, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}
      {...panResponder.panHandlers}
    >
      <Animated.Image
        source={{ uri }}
        style={{
          width: LIGHTBOX_WIDTH,
          height: LIGHTBOX_HEIGHT,
          transform: [{ scale }, { translateX }, { translateY }],
        }}
        resizeMode="contain"
      />
    </View>
  );
});

export default LightboxPage;
