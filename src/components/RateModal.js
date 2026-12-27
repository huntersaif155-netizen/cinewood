import React, { useState, useRef, useEffect } from 'react';
import { Modal, View, Text, StyleSheet, Animated, LayoutAnimation, TouchableOpacity } from 'react-native';
import ReanimatedView, { useSharedValue, useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { BlurView } from 'expo-blur';
import { Star, ThumbsUp, Lock } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, SPACING } from '../theme/tokens';
import EngagingSlider from './EngagingSlider';
import Buttercup from './Buttercup';
import Confetti from './Confetti';
import PressScale from './PressScale';
import RatingPrivacyScreen from './RatingPrivacyScreen';
import RatingContactPickerScreen from './RatingContactPickerScreen';
import { playConfirmSound } from '../services/sounds';
import { getFriends } from '../services/db';
import { auth } from '../services/firebase';

const TOTAL_STEPS = 2;

const RATING_MESSAGES = {
  1: 'Absolute Trash 💀',
  2: 'Painful',
  3: 'Pretty Bad',
  4: 'Meh',
  5: 'Average',
  6: 'Decent',
  7: 'Pretty Good',
  8: 'Great Watch',
  9: 'Masterpiece Candidate',
  10: 'Absolute Cinema 🎬🔥',
};

function getRatingLabel(val) {
  const bucket = Math.min(10, Math.max(1, Math.round(val)));
  return RATING_MESSAGES[bucket];
}

function getRecommendLabel(val) {
  if (val < 20) return 'Not really';
  if (val < 40) return 'Probably not';
  if (val < 60) return 'Maybe';
  if (val < 80) return 'Pretty likely';
  if (val < 95) return 'Definitely';
  return '100% Yes!';
}

export default function RateModal({
  visible, initialRating = 5.0, onSubmit, onCancel,
  initialVisibility = 'everyone', initialVisibilityUserIds = [],
}) {
  const colors = useThemeColors();
  const [step, setStep] = useState(0);
  const [rating, setRating] = useState(initialRating || 5.0);
  const [recommendPercent, setRecommendPercent] = useState(70);
  const [celebrating, setCelebrating] = useState(false);
  // Additional settings, optional, reached via the small lock/info icon
  // on the last step (see below). Not mandatory to touch; visibility
  // defaults to 'everyone', identical to today's behavior, if the user
  // never opens it. 'rate' / 'privacy' / 'contacts' are the 3 screens in
  // this modal's own little push/pop stack, see navigateTo below.
  const [screen, setScreen] = useState('rate');
  const [visibility, setVisibility] = useState(initialVisibility);
  const [visibilityUserIds, setVisibilityUserIds] = useState(initialVisibilityUserIds);
  const [friends, setFriends] = useState([]);

  // Fetched lazily, only once someone actually opens Privacy, most
  // ratings never touch this screen at all.
  useEffect(() => {
    if (screen !== 'privacy' || friends.length || !auth.currentUser) return;
    getFriends(auth.currentUser.uid).then(setFriends).catch(() => {});
  }, [screen]);

  const screenSlideX = useSharedValue(0);
  const screenOpacity = useSharedValue(1);
  const screenAnimStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: screenSlideX.value }],
    opacity: screenOpacity.value,
  }));

  // Push/pop between this modal's 3 internal screens with a quick
  // slide + fade, "its own screen, with a way back" without needing a
  // real navigator route (this whole thing lives inside one RN <Modal>).
  const navigateTo = (next, direction) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    screenSlideX.value = direction * 28;
    screenOpacity.value = 0;
    setScreen(next);
    screenSlideX.value = withTiming(0, { duration: 260 });
    screenOpacity.value = withTiming(1, { duration: 220 });
  };

  const slideAnim = useRef(new Animated.Value(0)).current;
  const cardScale = useRef(new Animated.Value(0.92)).current;
  const cardOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      // Re-sync from whatever this title's existing rating (if any) was
      // already set to, opening the modal to edit a rating that was
      // marked private shouldn't silently default it back to Everyone.
      setVisibility(initialVisibility);
      setVisibilityUserIds(initialVisibilityUserIds);
      setScreen('rate');
      Animated.parallel([
        Animated.spring(cardScale, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 8 }),
        Animated.timing(cardOpacity, { toValue: 1, duration: 250, useNativeDriver: true }),
      ]).start();
    } else {
      cardScale.setValue(0.92);
      cardOpacity.setValue(0);
    }
  }, [visible]);

  const animateStep = () => {
    Animated.sequence([
      Animated.timing(slideAnim, { toValue: -8, duration: 100, useNativeDriver: true }),
      Animated.timing(slideAnim, { toValue: 0, duration: 200, useNativeDriver: true }),
    ]).start();
  };

  const reset = () => {
    setStep(0);
    setRating(initialRating || 5.0);
    setRecommendPercent(70);
    setCelebrating(false);
    setScreen('rate');
    setVisibility('everyone');
    setVisibilityUserIds([]);
  };

  const next = () => {
    if (step === 0) {
      playConfirmSound();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      // A perfect score gets a little fanfare before moving on, the
      // "5-star" celebration moment from the design brief, translated to
      // this screen's 1–10 scale as a 10/10.
      if (rating === 10) {
        setCelebrating(true);
        setTimeout(() => {
          setCelebrating(false);
          animateStep();
          setStep(1);
        }, 1100);
        return;
      }
    } else {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    animateStep();
    if (step < TOTAL_STEPS - 1) setStep(step + 1);
    else finish();
  };

  const finish = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onSubmit({
      stars: rating,
      recommendPercent,
      visibility,
      visibilityUserIds: (visibility === 'exceptList' || visibility === 'onlyList') ? visibilityUserIds : [],
    });
    reset();
  };

  const cancel = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    reset();
    onCancel();
  };

  const isLastStep = step === TOTAL_STEPS - 1;

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent>
      <BlurView intensity={40} tint="dark" style={styles.backdrop}>
        <Animated.View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.surface, shadowColor: colors.primary },
            { transform: [{ scale: cardScale }, { translateY: slideAnim }], opacity: cardOpacity },
          ]}
        >
          {celebrating && (
            <View style={[styles.celebrateOverlay, { backgroundColor: colors.surface }]} pointerEvents="none">
              <Confetti />
              <Buttercup size={88} pose="excited" />
              <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text, marginTop: 8 }}>
                Perfect score!
              </Text>
            </View>
          )}

          <ReanimatedView.View style={screenAnimStyle}>
            {screen === 'rate' && (
              <>
                {/* Progress dots */}
                <View style={styles.dots}>
                  {Array.from({ length: TOTAL_STEPS }).map((_, i) => (
                    <Animated.View
                      key={i}
                      style={[
                        styles.dot,
                        { backgroundColor: colors.border },
                        i === step && { backgroundColor: colors.primary, width: 20, borderRadius: 3 },
                        i < step && { backgroundColor: `${colors.primary}66` },
                      ]}
                    />
                  ))}
                </View>

                {/* Step 0, Rating */}
                {step === 0 && (
                  <>
                    <Text style={[styles.stepTitleText, styles.stepTitle, { color: colors.text }]}>Rate this</Text>
                    <EngagingSlider
                      value={rating}
                      onChange={setRating}
                      min={1.0}
                      max={10.0}
                      step={0.1}
                      decimals={1}
                      getLabel={getRatingLabel}
                      icon={Star}
                    />
                  </>
                )}

                {/* Step 1, Recommend percentage */}
                {step === 1 && (
                  <>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={[styles.stepTitleText, styles.stepTitle, { color: colors.text, marginBottom: 0 }]}>
                        How likely are you to{'\n'}recommend it to others?
                      </Text>
                    </View>
                    <EngagingSlider
                      value={recommendPercent}
                      onChange={setRecommendPercent}
                      min={0}
                      max={100}
                      step={1}
                      decimals={0}
                      getLabel={getRecommendLabel}
                      icon={ThumbsUp}
                    />

                    {/* Entry point into Privacy, deliberately just this
                        one small icon, no explanatory copy out here; it's
                        what someone curious taps to find out more. Lights
                        up once a non-default choice is set, as the only
                        hint anything was changed. */}
                    <View style={{ marginTop: SPACING.md, alignItems: 'center' }}>
                      <TouchableOpacity
                        onPress={() => navigateTo('privacy', 1)}
                        activeOpacity={0.7}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, paddingHorizontal: 16, borderRadius: 999, backgroundColor: colors.bg }}
                      >
                        <View
                          style={{
                            width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
                            backgroundColor: visibility !== 'everyone' ? colors.primary : `${colors.textSecondary}26`,
                          }}
                        >
                          <Lock size={11} color={visibility !== 'everyone' ? '#fff' : colors.textSecondary} />
                        </View>
                        <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>
                          {visibility === 'everyone' ? 'Visible to everyone' : visibility === 'none' ? 'Only you' : 'Limited audience'} · Change
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </>
                )}

                {/* Actions */}
                <View style={styles.actions}>
                  <PressScale
                    onPress={next}
                    style={[styles.nextBtn, { flex: 1, backgroundColor: isLastStep ? colors.success : colors.primary }]}
                  >
                    <Text style={styles.nextBtnText}>
                      {step === 0 ? 'Confirm rating' : 'Submit'}
                    </Text>
                  </PressScale>
                </View>

                <PressScale onPress={cancel} style={styles.cancelLink} scaleTo={0.95}>
                  <Text style={{ color: colors.text, ...TYPOGRAPHY.bodyBold }}>Cancel</Text>
                </PressScale>
              </>
            )}

            {screen === 'privacy' && (
              <RatingPrivacyScreen
                visibility={visibility}
                onChangeVisibility={setVisibility}
                selectedPeople={friends.filter((f) => visibilityUserIds.includes(f.id))}
                onOpenContacts={() => navigateTo('contacts', 1)}
                onBack={() => navigateTo('rate', -1)}
              />
            )}

            {screen === 'contacts' && (
              <RatingContactPickerScreen
                initialSelectedIds={visibilityUserIds}
                onConfirm={(ids) => { setVisibilityUserIds(ids); navigateTo('privacy', -1); }}
                onBack={() => navigateTo('privacy', -1)}
              />
            )}
          </ReanimatedView.View>
        </Animated.View>
      </BlurView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.30)',
    justifyContent: 'flex-end',
  },
  card: {
    borderTopLeftRadius: 28, borderTopRightRadius: 28,
    padding: 24, paddingBottom: 36,
  },
  celebrateOverlay: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 28,
    alignItems: 'center', justifyContent: 'center',
    zIndex: 10,
  },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginBottom: 16 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  stepTitleText: { ...TYPOGRAPHY.headingSmall },
  stepTitle: { textAlign: 'center', marginBottom: 24 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 24 },
  nextBtn: { borderRadius: 16, paddingVertical: 14, paddingHorizontal: 24, alignItems: 'center' },
  nextBtnText: { color: '#fff', ...TYPOGRAPHY.bodyBold },
  cancelLink: { marginTop: 10, minHeight: 52, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
});