import React, { useEffect, useMemo, useRef } from 'react';
import { View, Dimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue, useAnimatedStyle, withTiming, withSpring, runOnJS, interpolate, Extrapolation,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SWIPE_THRESHOLD = SCREEN_WIDTH * 0.28;
const FLY_OUT_DISTANCE = SCREEN_WIDTH * 1.2;
const MAX_VISIBLE_STACK = 3; // top card + 2 peeking behind it

// One card in the deck. `offset` is this card's position from the top
// (0 = the one you can drag, 1/2 = peeking behind it). Drag follows the
// finger 1:1 the whole time — this is a continuous pan, not a flick
// detector — and only resolves into a spring-back or a fling-away once
// the finger lifts, exactly like Tinder's own card stack.
//
// `dismissSignal` lets something OTHER than the drag (the card's own X
// button) trigger the identical fling-away animation — it's a plain
// number that increments each time a dismiss is requested; the card
// flings left whenever it sees a new value while it's the top card.
function SwipeCard({ children, isTop, offset, onSwipedAway, dismissSignal }) {
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const restScale = useSharedValue(1 - Math.min(offset, 2) * 0.045);
  const restY = useSharedValue(Math.min(offset, 2) * 10);

  // A card's `offset` only changes because the one above it just left —
  // animate the promotion (peeking card -> full-size top card) instead of
  // snapping, so the deck reads as one continuous stack rather than cards
  // popping into place.
  useEffect(() => {
    restScale.value = withTiming(1 - Math.min(offset, 2) * 0.045, { duration: 260 });
    restY.value = withTiming(Math.min(offset, 2) * 10, { duration: 260 });
  }, [offset]);

  const fling = (dir) => {
    translateX.value = withTiming(dir * FLY_OUT_DISTANCE, { duration: 240 }, (finished) => {
      if (finished) runOnJS(onSwipedAway)();
    });
    translateY.value = withTiming(translateY.value + 30, { duration: 240 });
  };

  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) { firstRun.current = false; return; }
    if (isTop) fling(-1);
  }, [dismissSignal]);

  const pan = Gesture.Pan()
    .enabled(isTop)
    .activeOffsetX([-10, 10])
    .failOffsetY([-70, 70])
    .onChange((e) => {
      translateX.value = e.translationX;
      translateY.value = e.translationY * 0.12;
    })
    .onEnd((e) => {
      const past = Math.abs(translateX.value) > SWIPE_THRESHOLD;
      const fast = Math.abs(e.velocityX) > 900;
      if (past || fast) {
        runOnJS(Haptics.selectionAsync)();
        runOnJS(fling)(translateX.value >= 0 ? 1 : -1);
      } else {
        translateX.value = withSpring(0, { damping: 18, stiffness: 220 });
        translateY.value = withSpring(0, { damping: 18, stiffness: 220 });
      }
    });

  const cardStyle = useAnimatedStyle(() => {
    const rotate = isTop
      ? interpolate(translateX.value, [-SCREEN_WIDTH, 0, SCREEN_WIDTH], [-12, 0, 12], Extrapolation.CLAMP)
      : 0;
    return {
      zIndex: MAX_VISIBLE_STACK - offset,
      opacity: offset >= MAX_VISIBLE_STACK ? 0 : 1,
      transform: [
        { translateX: translateX.value },
        { translateY: translateY.value + restY.value },
        { rotate: `${rotate}deg` },
        { scale: isTop ? 1 : restScale.value },
      ],
    };
  });

  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[{ position: 'absolute', width: '100%' }, cardStyle]}>
        {children}
      </Animated.View>
    </GestureDetector>
  );
}

// Home's "friends' reviews" — a Tinder/IG-story-style deck, one review on
// screen at a time. onSwipedAway fires once a card has fully left the
// stack, by drag-swipe or by the X button's dismissSignal fling alike —
// FriendReviewsFeed.js treats both identically and persists the dismissal
// (clearReviewFromFeed) either way, so a cleared review never comes back.
export default function SwipeableReviewStack({ reviews, renderCard, onAdvance, dismissSignals }) {
  const visible = useMemo(() => reviews.slice(0, MAX_VISIBLE_STACK), [reviews]);

  if (visible.length === 0) return null;

  return (
    <View style={{ height: 230 }}>
      {visible.map((row, i) => (
        <SwipeCard
          key={row.rating.id}
          isTop={i === 0}
          offset={i}
          onSwipedAway={onAdvance}
          dismissSignal={dismissSignals?.[row.rating.id] || 0}
        >
          {renderCard(row, i === 0)}
        </SwipeCard>
      ))}
    </View>
  );
}
