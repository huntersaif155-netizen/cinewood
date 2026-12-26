import React, { useRef, useMemo, useState, useEffect } from 'react';
import { Animated, PanResponder } from 'react-native';
import * as Haptics from 'expo-haptics';
import BadgeMedallion from './BadgeMedallion';

const LONG_PRESS_MS = 320;
const MOVE_CANCEL_PX = 8; // movement past this before the long-press timer fires cancels the pickup (reads as a tap/scroll attempt, not a drag)

// One badge in the featured row. Reports drag events up to the parent
// (which owns the actual order array and does the real index math) —
// this component only knows about its own finger.
//
// Gesture model, deliberately just two outcomes per touch:
//   short press, released quickly       → onTap (opens the detail sheet)
//   press-and-hold past 320ms, then move → picked up, dragging
// The PanResponder is created exactly ONCE per mount (empty useMemo deps)
// and never rebuilt — recreating panHandlers while a touch is actively in
// flight (which would happen if `index` were a dependency, since it
// changes mid-drag as items swap) can silently break the gesture on a
// real device. Everything the responder's closures need that *does*
// change over time is threaded through refs instead, kept in sync via
// effects, so the same responder instance always sees current values.
export default function DraggableFeaturedBadge({ badge, index, slotWidth, isDraggingAny, onDragStart, onDragMove, onDragEnd, onTap }) {
  const [lifted, setLifted] = useState(false);
  const dragX = useRef(new Animated.Value(0)).current;
  const liftScale = useRef(new Animated.Value(1)).current;

  const armedRef = useRef(false);
  const timerRef = useRef(null);

  const indexRef = useRef(index);
  const slotWidthRef = useRef(slotWidth);
  const badgeRef = useRef(badge);
  const onDragStartRef = useRef(onDragStart);
  const onDragMoveRef = useRef(onDragMove);
  const onDragEndRef = useRef(onDragEnd);
  const onTapRef = useRef(onTap);
  useEffect(() => { indexRef.current = index; }, [index]);
  useEffect(() => { slotWidthRef.current = slotWidth; }, [slotWidth]);
  useEffect(() => { badgeRef.current = badge; }, [badge]);
  useEffect(() => { onDragStartRef.current = onDragStart; }, [onDragStart]);
  useEffect(() => { onDragMoveRef.current = onDragMove; }, [onDragMove]);
  useEffect(() => { onDragEndRef.current = onDragEnd; }, [onDragEnd]);
  useEffect(() => { onTapRef.current = onTap; }, [onTap]);

  const panResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: () => {
      armedRef.current = false;
      timerRef.current = setTimeout(() => {
        armedRef.current = true;
        setLifted(true);
        dragX.setValue(0);
        Animated.spring(liftScale, { toValue: 1.12, useNativeDriver: true, friction: 6 }).start();
        Haptics.selectionAsync();
        // The index at the moment of pickup — a one-time read, so no
        // staleness concern even though it comes from a ref.
        onDragStartRef.current(indexRef.current);
      }, LONG_PRESS_MS);
    },
    onPanResponderMove: (_evt, gesture) => {
      if (!armedRef.current) {
        if (Math.abs(gesture.dx) > MOVE_CANCEL_PX || Math.abs(gesture.dy) > MOVE_CANCEL_PX) {
          clearTimeout(timerRef.current);
        }
        return;
      }
      dragX.setValue(gesture.dx);
      // gesture.dx is cumulative from the original touch-down, not from
      // the last move event — the parent relies on that to compute target
      // position from a fixed start point rather than compounding drift.
      onDragMoveRef.current(gesture.dx, slotWidthRef.current);
    },
    onPanResponderRelease: (_evt, gesture) => {
      clearTimeout(timerRef.current);
      if (armedRef.current) {
        armedRef.current = false;
        setLifted(false);
        Animated.parallel([
          Animated.spring(dragX, { toValue: 0, useNativeDriver: true, friction: 7 }),
          Animated.spring(liftScale, { toValue: 1, useNativeDriver: true, friction: 6 }),
        ]).start();
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onDragEndRef.current();
      } else if (Math.abs(gesture.dx) < MOVE_CANCEL_PX && Math.abs(gesture.dy) < MOVE_CANCEL_PX) {
        onTapRef.current(badgeRef.current);
      }
    },
    onPanResponderTerminate: () => {
      clearTimeout(timerRef.current);
      armedRef.current = false;
      setLifted(false);
      dragX.setValue(0);
      liftScale.setValue(1);
      onDragEndRef.current();
    },
  }), []); // created exactly once — never recreated mid-gesture

  return (
    <Animated.View
      {...panResponder.panHandlers}
      style={{
        transform: [{ translateX: lifted ? dragX : 0 }, { scale: liftScale }],
        zIndex: lifted ? 10 : 1,
        opacity: isDraggingAny && !lifted ? 0.9 : 1,
      }}
    >
      <BadgeMedallion badge={badge} size="featured" showLabel={false} />
    </Animated.View>
  );
}
