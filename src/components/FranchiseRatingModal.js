import React, { useEffect, useState, useMemo, useRef } from 'react';
import { Modal, View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import ReanimatedView, { FadeInRight } from 'react-native-reanimated';
import { BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import { Check, Film, Star } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import PressScale from './PressScale';
import AnimatedProgressBar from './AnimatedProgressBar';
import Confetti from './Confetti';

const SCORE_ROWS = [[1, 2, 3, 4, 5], [6, 7, 8, 9, 10]];
const LABELS = ['Unwatchable', 'Rough', 'Weak', 'Meh', 'Okay', 'Decent', 'Good', 'Great', 'Superb', 'Masterpiece'];
const FACES = ['😖', '😖', '😕', '😕', '😐', '🙂', '🙂', '😍', '😍', '🤩'];

// One card per franchise title. Same tap-to-score pattern as
// SeasonRatingModal, but each pick is its own separate rating (a
// different content doc per movie), not one field on a single show doc.
// Already-rated titles show locked with their score, so coming back later
// ("Continue rating franchise") only offers the ones still unwatched.
function PartStage({ part, value, onPick, onSkip, colors }) {
  return (
    <ReanimatedView.View key={part.tmdbId} entering={FadeInRight.duration(180)}>
      <Text style={{ ...TYPOGRAPHY.title, color: colors.text, textAlign: 'center' }} numberOfLines={2}>{part.name}</Text>
      <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, textAlign: 'center' }}>
        {part.year || ''}
      </Text>
      <Text style={{ fontSize: 40, textAlign: 'center', marginVertical: 6 }}>{value != null ? FACES[value - 1] : '🍿'}</Text>
      <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.primary, textAlign: 'center', marginBottom: 12 }}>
        {value != null ? LABELS[value - 1] : 'How was it?'}
      </Text>
      {SCORE_ROWS.map((row, i) => (
        <View key={i} style={styles.dotRow}>
          {row.map((n) => (
            <PressScale
              key={n}
              onPress={() => onPick(n)}
              scaleTo={0.9}
              accessibilityLabel={`${n} out of 10`}
              style={[styles.dot, { backgroundColor: value === n ? colors.primary : colors.bg }]}
            >
              <Text style={{ ...TYPOGRAPHY.title, color: value === n ? '#fff' : colors.text }}>{n}</Text>
            </PressScale>
          ))}
        </View>
      ))}
      <TouchableOpacity onPress={onSkip} style={styles.skip}>
        <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.textSecondary }}>{value == null ? "Haven't watched it" : 'Next title'}</Text>
      </TouchableOpacity>
    </ReanimatedView.View>
  );
}

export default function FranchiseRatingModal({ visible, parts, initialRatings, onSubmit, onCancel }) {
  const colors = useThemeColors();
  const [ratings, setRatings] = useState({});
  const [expanded, setExpanded] = useState(null);
  const [celebrate, setCelebrate] = useState(false);
  const celebratedRef = useRef(false);
  // The ref blocks a second tap instantly, the state updates the button.
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const advanceTimer = useRef(null);
  const stripRef = useRef(null);

  const lockedKeys = useMemo(() => new Set(Object.keys(initialRatings || {})), [initialRatings]);
  const unratedParts = useMemo(() => (parts || []).filter((p) => !lockedKeys.has(String(p.tmdbId))), [parts, lockedKeys]);
  const total = parts ? parts.length : 0;
  const continuing = lockedKeys.size > 0;

  useEffect(() => {
    if (!visible) return;
    setRatings({});
    setCelebrate(false);
    celebratedRef.current = false;
    savingRef.current = false;
    setSaving(false);
    setExpanded(unratedParts[0] ? unratedParts[0].tmdbId : null);
  }, [visible]);

  useEffect(() => () => { if (advanceTimer.current) clearTimeout(advanceTimer.current); }, []);

  const newValues = Object.values(ratings).filter((v) => v != null);
  const newlyRatedCount = newValues.length;
  const allDone = lockedKeys.size + newlyRatedCount === total;
  const canSubmit = newlyRatedCount >= 1;

  // Just for the "X.X avg" shown while rating, combining the titles
  // already rated with whatever is newly picked in this session.
  const combinedAverage = useMemo(() => {
    const already = (parts || [])
      .map((p) => initialRatings?.[String(p.tmdbId)])
      .filter((v) => v != null);
    const all = [...already, ...newValues];
    if (!all.length) return null;
    return Math.round((all.reduce((a, b) => a + b, 0) / all.length) * 10) / 10;
  }, [parts, initialRatings, newValues]);

  useEffect(() => {
    if (allDone && newlyRatedCount > 0 && !celebratedRef.current) {
      celebratedRef.current = true;
      setCelebrate(true);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const t = setTimeout(() => setCelebrate(false), 2400);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [allDone, newlyRatedCount]);

  const current = unratedParts.find((x) => x.tmdbId === expanded) || unratedParts[0];

  const select = (tmdbId) => {
    Haptics.selectionAsync();
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
    setExpanded(tmdbId);
    const index = (parts || []).findIndex((x) => x.tmdbId === tmdbId);
    stripRef.current?.scrollTo({ x: Math.max(0, (index - 2) * 58), animated: true });
  };

  const pick = (part, n) => {
    Haptics.selectionAsync();
    const next = { ...ratings, [part.tmdbId]: n };
    setRatings(next);
    setExpanded(part.tmdbId);
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
    advanceTimer.current = setTimeout(() => {
      const after = unratedParts.find((x) => x.tmdbId !== part.tmdbId && next[x.tmdbId] == null);
      if (after) select(after.tmdbId);
    }, 220);
  };

  const skip = (part) => {
    const after = unratedParts.find((x) => x.tmdbId !== part.tmdbId && ratings[x.tmdbId] == null);
    if (after) select(after.tmdbId);
  };

  const submit = async () => {
    if (!canSubmit || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    try {
      await onSubmit(ratings);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  if (!parts) return null;

  const submitLabel = !canSubmit
    ? 'Rate a title to start'
    : allDone
      ? (continuing ? 'Finish rating' : 'Submit ratings')
      : `Save ${newlyRatedCount} new title${newlyRatedCount === 1 ? '' : 's'}`;

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent>
      <BlurView intensity={40} tint="dark" style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text, textAlign: 'center', marginBottom: 4 }}>
            {continuing ? 'Continue rating' : 'Rate the franchise'}
          </Text>
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, textAlign: 'center', marginBottom: 14 }}>
            {continuing
              ? `${lockedKeys.size} of ${total} titles done. Add the rest whenever you like.`
              : "Rate the ones you've watched. Skip the rest for now."}
          </Text>

          <ScrollView
            ref={stripRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 10, paddingBottom: 14 }}
          >
            {(parts || []).map((part) => {
              const isLocked = lockedKeys.has(String(part.tmdbId));
              const newScore = ratings[part.tmdbId];
              const active = current?.tmdbId === part.tmdbId;
              const score = isLocked ? initialRatings[String(part.tmdbId)] : newScore;
              return (
                <PressScale
                  key={part.tmdbId}
                  onPress={() => { if (!isLocked) select(part.tmdbId); }}
                  style={{ alignItems: 'center' }}
                  scaleTo={0.94}
                >
                  <View style={[styles.thumb, { borderColor: active ? colors.primary : 'transparent', backgroundColor: colors.bg, opacity: isLocked ? 0.55 : 1 }]}>
                    {part.posterUrl ? (
                      <Image source={{ uri: part.posterUrl }} style={styles.poster} contentFit="cover" cachePolicy="memory-disk" />
                    ) : (
                      <View style={[styles.poster, { alignItems: 'center', justifyContent: 'center' }]}>
                        <Film size={16} color={colors.textSecondary} />
                      </View>
                    )}
                    {isLocked && (
                      <View style={styles.lockedBadge}>
                        <Check size={10} color="#fff" />
                      </View>
                    )}
                  </View>
                  <Text style={{ ...TYPOGRAPHY.captionBold, color: score != null ? colors.primary : colors.textSecondary }}>
                    {score != null ? `${score}` : '-'}
                  </Text>
                </PressScale>
              );
            })}
          </ScrollView>

          {current ? (
            <PartStage
              part={current}
              value={ratings[current.tmdbId] ?? null}
              onPick={(n) => pick(current, n)}
              onSkip={() => skip(current)}
              colors={colors}
            />
          ) : (
            <Text style={{ ...TYPOGRAPHY.body, color: colors.textSecondary, textAlign: 'center', paddingVertical: 20 }}>
              Every title here is already rated.
            </Text>
          )}

          <View style={[styles.summary, { borderTopColor: colors.border }]}>
            <AnimatedProgressBar progress={total ? (lockedKeys.size + newlyRatedCount) / total : 0} colors={colors} trackHeight={8} />
            <View style={styles.summaryRow}>
              <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.textSecondary }}>
                {allDone ? 'All titles rated' : `${lockedKeys.size + newlyRatedCount} of ${total} titles`}
              </Text>
              {combinedAverage != null && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Star size={14} color={colors.secondary} fill={colors.secondary} />
                  <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.primary }}>{combinedAverage.toFixed(1)}</Text>
                </View>
              )}
            </View>
          </View>

          <PressScale
            onPress={submit}
            disabled={saving}
            style={[styles.submitBtn, { backgroundColor: canSubmit ? (allDone ? colors.success : colors.primary) : colors.border, opacity: canSubmit ? 1 : 0.7 }]}
          >
            <Check size={18} color="#fff" />
            <Text style={styles.submitBtnText}>{saving ? 'Saving...' : submitLabel}</Text>
          </PressScale>

          <PressScale onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onCancel(); }} style={[styles.cancelLink, { backgroundColor: colors.bg }]} scaleTo={0.97}>
            <Text style={{ color: colors.text, ...TYPOGRAPHY.bodyBold }}>{canSubmit ? 'Cancel' : 'Close'}</Text>
          </PressScale>
        </View>
        {celebrate && <Confetti />}
      </BlurView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.30)', justifyContent: 'flex-end' },
  card: { borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingBottom: 32, maxHeight: '92%' },
  dotRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 },
  dot: { width: 56, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  thumb: { width: 38, height: 56, borderWidth: 2, borderRadius: 9, padding: 2, marginBottom: 4 },
  poster: { width: 34, height: 52, borderRadius: 6 },
  lockedBadge: {
    position: 'absolute', top: -4, right: -4, width: 16, height: 16, borderRadius: 8,
    backgroundColor: '#2BB673', alignItems: 'center', justifyContent: 'center',
  },
  skip: { alignSelf: 'center', minHeight: 40, paddingHorizontal: 20, justifyContent: 'center' },
  summary: { borderTopWidth: 1, paddingTop: 14, marginTop: 4 },
  summaryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  submitBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderRadius: 16, paddingVertical: 14, marginTop: 12,
  },
  submitBtnText: { color: '#fff', ...TYPOGRAPHY.bodyBold },
  cancelLink: { marginTop: 10, minHeight: 52, borderRadius: 16, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
});
