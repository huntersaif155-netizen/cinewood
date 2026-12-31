import React, { useEffect, useRef } from 'react';
import { Animated, Easing } from 'react-native';
import Svg, { Path, Circle, Ellipse, Rect } from 'react-native-svg';
import { useFrostlight } from './Frostlight';

const AnimatedSvg = Animated.createAnimatedComponent(Svg);

/**
 * Buttercup, Cinewood's mascot. A friendly popcorn-bucket character built
 * entirely from flat SVG shapes (no illustration assets, see the
 * "MASCOT / SILLY FACTOR" note in the design brief). Meant to live in empty
 * states, the import success screen, onboarding, Wrapped, and pop up with
 * confetti on a top rating.
 *
 * pose: 'neutral' | 'happy' | 'excited' | 'sleepy' | 'proud' | 'thinking'
 *       | 'pointing' | 'cheering'
 *   neutral , default empty-state face, gentle idle bob
 *   happy   , small smile, used for success/done moments
 *   excited , big grin + raised "arms" (kernels), used with confetti
 *   sleepy  , closed eyes, used for "nothing here yet" empty states
 *   proud   , chin slightly up, chest-out posture, confident smile
 *   thinking, eyes glance up-and-off to one side, closed-mouth press
 *   pointing, one arm raised and extended, the other resting, draws the
 *              eye toward something next to Buttercup (e.g. a date)
 *   cheering, both arms thrown up wide, biggest grin, the celebratory
 *              "we did it" pose, distinct from excited's more contained one
 *
 * animated: if true, adds a slow idle bob (disable inside lists/rows where
 * a constantly-moving element would be distracting).
 */
export default function Buttercup({ size = 96, pose = 'neutral', animated = true, style }) {
  const frost = useFrostlight();
  const bob = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!animated) return undefined;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 1400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [animated, bob]);

  const translateY = bob.interpolate({ inputRange: [0, 1], outputRange: [0, -4] });

  const eyesClosed = pose === 'sleepy';
  const eyesGlance = pose === 'thinking';

  // Arm layout, most poses use the original symmetric kernel "arms" at
  // rest (18/64) or raised (16/52 mirrored). pointing/cheering break that
  // symmetry, so they get their own explicit left/right placement.
  let leftArm = { cx: 18, cy: 64, r: 5.5 };
  let rightArm = { cx: 82, cy: 64, r: 5.5 };
  if (pose === 'excited' || pose === 'proud') {
    leftArm = { cx: 16, cy: 52, r: 6 };
    rightArm = { cx: 84, cy: 52, r: 6 };
  } else if (pose === 'cheering') {
    leftArm = { cx: 12, cy: 42, r: 6.5 };
    rightArm = { cx: 88, cy: 42, r: 6.5 };
  } else if (pose === 'pointing') {
    leftArm = { cx: 18, cy: 64, r: 5.5 };
    rightArm = { cx: 90, cy: 50, r: 6 }; // raised + extended toward the right
  }

  return (
    <AnimatedSvg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      style={[{ transform: [{ translateY: animated ? translateY : 0 }] }, style]}
    >
      {/* Popcorn puffs bursting out the top */}
      <Circle cx="32" cy="26" r="11" fill="#FFF6E8" stroke="#F0DEBB" strokeWidth="1.5" />
      <Circle cx="50" cy="18" r="13" fill="#FFF6E8" stroke="#F0DEBB" strokeWidth="1.5" />
      <Circle cx="68" cy="26" r="11" fill="#FFF6E8" stroke="#F0DEBB" strokeWidth="1.5" />
      <Circle cx="41" cy="22" r="8" fill="#FFFDF7" />
      <Circle cx="59" cy="22" r="8" fill="#FFFDF7" />

      {/* Bucket body, red & cream stripes, trapezoid shape */}
      <Path d="M 22 40 L 78 40 L 71 88 Q 50 94 29 88 Z" fill="#FFF6E8" />
      <Path d="M 22 40 L 33.3 40 L 30.4 88 Q 25 87 29 88 L 22 40 Z" fill="#E8543F" />
      <Path d="M 44.7 40 L 55.3 40 L 52.9 89.3 Q 50 89.5 47.1 89.3 L 44.7 40 Z" fill="#E8543F" />
      <Path d="M 66.7 40 L 78 40 L 71 88 Q 74.5 87.3 69.6 88 L 66.7 40 Z" fill="#E8543F" />
      <Path d="M 22 40 L 78 40 L 76.5 46 L 23.5 46 Z" fill="#F0DEBB" opacity="0.6" />

      {/* Face */}
      {eyesClosed ? (
        <>
          <Path d="M 38 58 Q 41 61 44 58" stroke="#3B2A1E" strokeWidth="2.4" strokeLinecap="round" fill="none" />
          <Path d="M 56 58 Q 59 61 62 58" stroke="#3B2A1E" strokeWidth="2.4" strokeLinecap="round" fill="none" />
        </>
      ) : eyesGlance ? (
        <>
          <Circle cx="43" cy="56" r="3.2" fill="#3B2A1E" />
          <Circle cx="61" cy="56" r="3.2" fill="#3B2A1E" />
        </>
      ) : (
        <Circle cx="41" cy="58" r="3.4" fill="#3B2A1E" />
      )}
      {!eyesClosed && !eyesGlance && <Circle cx="59" cy="58" r="3.4" fill="#3B2A1E" />}

      {(pose === 'excited' || pose === 'cheering') && (
        <>
          <Ellipse cx="32" cy="66" rx="5" ry="3.2" fill="#FFB4A1" opacity="0.8" />
          <Ellipse cx="68" cy="66" rx="5" ry="3.2" fill="#FFB4A1" opacity="0.8" />
        </>
      )}

      {pose === 'excited' || pose === 'cheering' ? (
        <Path d="M 36 68 Q 50 82 64 68" stroke="#3B2A1E" strokeWidth="2.6" strokeLinecap="round" fill="none" />
      ) : pose === 'happy' || pose === 'proud' ? (
        <Path d="M 39 68 Q 50 76 61 68" stroke="#3B2A1E" strokeWidth="2.4" strokeLinecap="round" fill="none" />
      ) : pose === 'thinking' ? (
        <Path d="M 43 70 Q 50 71 57 70" stroke="#3B2A1E" strokeWidth="2.2" strokeLinecap="round" fill="none" />
      ) : pose === 'pointing' ? (
        <Path d="M 40 68 Q 50 75 60 68" stroke="#3B2A1E" strokeWidth="2.4" strokeLinecap="round" fill="none" />
      ) : (
        <Path d="M 42 69 Q 50 73 58 69" stroke="#3B2A1E" strokeWidth="2.2" strokeLinecap="round" fill="none" />
      )}

      {/* "Chest" puff, only proud gets a slightly larger center puff, for
          the chest-out silhouette, without adding new shape types. */}
      {pose === 'proud' && <Circle cx="50" cy="35" r="6" fill="#FFFDF7" opacity="0.9" />}

      {/* Little arms, kernels; position/size vary per pose above */}
      <Circle cx={leftArm.cx} cy={leftArm.cy} r={leftArm.r} fill="#FFF6E8" stroke="#F0DEBB" strokeWidth="1.5" />
      <Circle cx={rightArm.cx} cy={rightArm.cy} r={rightArm.r} fill="#FFF6E8" stroke="#F0DEBB" strokeWidth="1.5" />

      {/* Frostlight: velvet hat with a fur brim, and a knitted scarf */}
      {frost ? (
        <>
          <Path d="M 32 18 C 36 0 58 -4 70 6 C 77 11 80 17 79 25 C 74 17 70 15 66 18 Z" fill="#9C3044" />
          <Path d="M 40 10 C 48 2 60 2 68 8" stroke="#C25066" strokeWidth="2.5" strokeLinecap="round" fill="none" />
          <Rect x="28" y="15" width="43" height="9" rx="4.5" fill="#FFFDF7" stroke="#E8DCC4" strokeWidth="0.8" />
          <Circle cx="79" cy="27" r="6" fill="#FFFDF7" stroke="#E8DCC4" strokeWidth="0.8" />
          <Path d="M 25 73 Q 50 81 75 73 L 74 81 Q 50 89 26 81 Z" fill="#1F5C49" />
          <Path d="M 26 77 Q 50 85 74 77" stroke="#E3C58A" strokeWidth="1.4" fill="none" />
          <Path d="M 61 80 L 71 77 L 74 95 L 65 96 Z" fill="#1F5C49" />
          <Path d="M 64 90 L 73 89" stroke="#E3C58A" strokeWidth="1.4" />
        </>
      ) : null}
    </AnimatedSvg>
  );
}
