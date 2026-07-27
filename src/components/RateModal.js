import React, { useState, useRef, useEffect } from 'react';
import { Modal, View, Text, TextInput, TouchableOpacity, StyleSheet, Animated } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { colors, gradients, spacing, radius, typography } from '../theme/theme';
import RatingSlider from './RatingSlider';
import { playConfirmSound } from '../services/sounds';

const RECOMMEND_OPTIONS = ['Definitely', 'Yeah', 'Maybe', 'Maybe not', 'No'];
const TOTAL_STEPS = 4;

export default function RateModal({ visible, initialRating = 5.0, onSubmit, onCancel }) {
  const [step, setStep] = useState(0);
  const [rating, setRating] = useState(initialRating || 5.0);
  const [oneWord, setOneWord] = useState('');
  const [recommend, setRecommend] = useState(null);
  const [review, setReview] = useState('');

  // Slide animation for step transitions
  const slideAnim = useRef(new Animated.Value(0)).current;
  const cardScale = useRef(new Animated.Value(0.92)).current;
  const cardOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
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
    setOneWord('');
    setRecommend(null);
    setReview('');
  };

  const wordCount = review.trim() === '' ? 0 : review.trim().split(/\s+/).length;

  const next = () => {
    if (step === 0) {
      // Confirm rating — fire sound + strong haptic
      playConfirmSound();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    animateStep();
    if (step < TOTAL_STEPS - 1) setStep(step + 1);
    else finish();
  };

  const skip = () => {
    if (step === 0) return;
    Haptics.selectionAsync();
    animateStep();
    if (step < TOTAL_STEPS - 1) setStep(step + 1);
    else finish();
  };

  const finish = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onSubmit({ stars: rating, oneWord: oneWord.trim() || null, recommend, review: review.trim() || null });
    reset();
  };

  const cancel = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    reset();
    onCancel();
  };

  const isLastStep = step === TOTAL_STEPS - 1;

  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={styles.backdrop}>
        <Animated.View style={[styles.card, { transform: [{ scale: cardScale }, { translateY: slideAnim }], opacity: cardOpacity }]}>

          {/* Progress dots */}
          <View style={styles.dots}>
            {Array.from({ length: TOTAL_STEPS }).map((_, i) => (
              <Animated.View
                key={i}
                style={[styles.dot, i === step && styles.dotActive, i < step && styles.dotDone]}
              />
            ))}
          </View>

          {/* Step 0 — Slider */}
          {step === 0 && (
            <>
              <Text style={[typography.h2, styles.stepTitle]}>Rate this</Text>
              <RatingSlider value={rating} onChange={setRating} />
            </>
          )}

          {/* Step 1 — One word */}
          {step === 1 && (
            <>
              <Text style={[typography.h2, styles.stepTitle]}>One word to describe it</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. Gripping"
                placeholderTextColor={colors.textSecondary}
                value={oneWord}
                onChangeText={setOneWord}
                maxLength={20}
                autoFocus
              />
            </>
          )}

          {/* Step 2 — Recommend */}
          {step === 2 && (
            <>
              <Text style={[typography.h2, styles.stepTitle]}>Would you recommend it?</Text>
              {RECOMMEND_OPTIONS.map((opt) => (
                <TouchableOpacity
                  key={opt}
                  style={[styles.option, recommend === opt && styles.optionActive]}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setRecommend(opt);
                  }}
                >
                  <Text style={{ color: recommend === opt ? colors.textPrimary : colors.textSecondary, fontWeight: recommend === opt ? '600' : '400' }}>
                    {opt}
                  </Text>
                  {recommend === opt && (
                    <View style={styles.optionCheck}>
                      <Text style={{ color: colors.accentBlue, fontSize: 14 }}>✓</Text>
                    </View>
                  )}
                </TouchableOpacity>
              ))}
            </>
          )}

          {/* Step 3 — Review */}
          {step === 3 && (
            <>
              <Text style={[typography.h2, styles.stepTitle]}>Write a review</Text>
              <TextInput
                style={[styles.input, { height: 120, textAlignVertical: 'top' }]}
                placeholder="What did you think? (max 250 words)"
                placeholderTextColor={colors.textSecondary}
                value={review}
                onChangeText={(t) => {
                  const words = t.trim().split(/\s+/);
                  if (words.length <= 250 || t.length < review.length) setReview(t);
                }}
                multiline
                autoFocus
              />
              <Text style={[typography.caption, { marginTop: spacing.xs }]}>{wordCount}/250 words</Text>
            </>
          )}

          {/* Actions */}
          <View style={styles.actions}>
            {step > 0 && (
              <TouchableOpacity onPress={skip} style={styles.skipBtn}>
                <Text style={{ color: colors.textSecondary }}>Skip</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={next}
              style={[styles.nextBtnWrapper, step === 0 && { flex: 1 }]}
              activeOpacity={0.85}
            >
              <LinearGradient
                colors={step === 0 ? gradients.blueButton : isLastStep ? ['#2ecf6b', '#1aaa55'] : gradients.blueButton}
                style={styles.nextBtn}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
              >
                <Text style={styles.nextBtnText}>
                  {step === 0 ? 'Confirm rating' : isLastStep ? 'Submit' : 'Next →'}
                </Text>
              </LinearGradient>
            </TouchableOpacity>
          </View>

          <TouchableOpacity onPress={cancel} style={styles.cancelLink}>
            <Text style={{ color: colors.textSecondary, fontSize: 12 }}>Cancel</Text>
          </TouchableOpacity>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.80)',
    justifyContent: 'center', padding: spacing.lg,
  },
  card: {
    backgroundColor: colors.surface, borderRadius: radius.xl,
    padding: spacing.lg, borderWidth: 1, borderColor: colors.border,
    shadowColor: colors.accentBlue, shadowOpacity: 0.2, shadowRadius: 24, elevation: 12,
  },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginBottom: spacing.md },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.border },
  dotActive: { backgroundColor: colors.accentBlue, width: 20, borderRadius: 3 },
  dotDone: { backgroundColor: colors.accentBlueDim },
  stepTitle: { textAlign: 'center', marginBottom: spacing.lg },
  input: {
    backgroundColor: colors.surfaceElevated, borderColor: colors.border,
    borderWidth: 1, borderRadius: radius.md, padding: spacing.md,
    color: colors.textPrimary, fontSize: 15,
  },
  option: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    padding: spacing.md, borderRadius: radius.md, borderWidth: 1,
    borderColor: colors.border, marginBottom: spacing.sm,
  },
  optionActive: { backgroundColor: colors.accentBlueDim, borderColor: colors.accentBlue },
  optionCheck: {},
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
  skipBtn: { paddingHorizontal: spacing.md, justifyContent: 'center' },
  nextBtnWrapper: {},
  nextBtn: { borderRadius: radius.md, paddingVertical: 14, paddingHorizontal: spacing.lg, alignItems: 'center' },
  nextBtnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  cancelLink: { marginTop: spacing.md, alignSelf: 'center' },
});
