import React, { useEffect, useState, useMemo, useRef } from 'react';
import { Modal, View, Text, ScrollView, TouchableOpacity, StyleSheet, LayoutAnimation } from 'react-native';
import ReanimatedView, { useSharedValue, useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import { Check, ChevronDown, ChevronUp, Lock, Tv, Star } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, RADIUS, SPACING } from '../theme/tokens';
import PressScale from './PressScale';
import AnimatedProgressBar from './AnimatedProgressBar';
import Confetti from './Confetti';
import RatingPrivacyScreen from './RatingPrivacyScreen';
import RatingContactPickerScreen from './RatingContactPickerScreen';
import { getFriends } from '../services/db';
import { auth } from '../services/firebase';

const SCORE_ROWS = [[1, 2, 3, 4, 5], [6, 7, 8, 9, 10]];
const LABELS = ['Unwatchable', 'Rough', 'Weak', 'Meh', 'Okay', 'Decent', 'Good', 'Great', 'Superb', 'Masterpiece'];
const FACES = ['😖', '😖', '😕', '😕', '😐', '🙂', '🙂', '😍', '😍', '🤩'];

function formatMinutes(total) {
  if (!total || total < 1) return '';
  const h = Math.floor(total / 60);
  const m = Math.round(total % 60);
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

// One card per season. Tapping the header opens the score picker (two rows of
// big tap targets, with a reaction line under them), picking a score closes it
// and the modal moves on to the next unrated season by itself, so rating a
// whole show is a quick run of taps. Everything sits on one scrollable screen,
// so going back to change season 2 is just scrolling up and tapping it.
function SeasonCard({ season, value, expanded, onToggle, onPick, onSkip, avgMinutes, colors }) {
  const episodes = season.episode_count || 0;
  const runtime = formatMinutes(episodes * avgMinutes);
  return (
    <View
      style={[
        styles.seasonCard,
        { backgroundColor: colors.bg, borderColor: expanded ? colors.primary : colors.border },
      ]}
    >
      <PressScale onPress={onToggle} style={styles.seasonHead} scaleTo={0.98}>
        {season.posterUrl ? (
          <Image source={{ uri: season.posterUrl }} style={styles.poster} contentFit="cover" cachePolicy="memory-disk" />
        ) : (
          <View style={[styles.poster, { backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }]}>
            <Tv size={16} color={colors.textSecondary} />
          </View>
        )}
        <View style={{ flex: 1 }}>
          <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.text }}>Season {season.season_number}</Text>
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>
            {episodes > 0 ? `${episodes} ep${episodes === 1 ? '' : 's'}` : ''}{episodes > 0 && runtime ? ' \u00B7 ' : ''}{runtime}
          </Text>
        </View>
        {value != null ? (
          <View style={[styles.scorePill, { backgroundColor: `${colors.primary}22` }]}>
            <Text style={{ fontSize: 15 }}>{FACES[value - 1]}</Text>
            <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.primary }}>{value}</Text>
          </View>
        ) : (
          <Text style={{ ...TYPOGRAPHY.captionBold, color: expanded ? colors.primary : colors.textSecondary }}>
            {expanded ? 'Pick a score' : 'Tap to rate'}
          </Text>
        )}
      </PressScale>

      {expanded && (
        <View style={{ paddingTop: SPACING.md }}>
          {SCORE_ROWS.map((row, i) => (
            <View key={i} style={styles.dotRow}>
              {row.map((n) => {
                const active = value === n;
                return (
                  <PressScale
                    key={n}
                    onPress={() => onPick(n)}
                    scaleTo={0.88}
                    style={[
                      styles.dot,
                      {
                        borderColor: active ? colors.primary : colors.border,
                        backgroundColor: active ? colors.primary : colors.surface,
                        borderWidth: active ? 2 : 1,
                      },
                    ]}
                  >
                    <Text style={{ ...TYPOGRAPHY.bodyBold, color: active ? '#fff' : colors.text }}>{n}</Text>
                  </PressScale>
                );
              })}
            </View>
          ))}
          <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.textSecondary, textAlign: 'center', marginTop: 2 }}>
            {value != null ? `${FACES[value - 1]}  ${LABELS[value - 1]}` : 'How was it?'}
          </Text>
          {value == null && (
            <TouchableOpacity onPress={onSkip} style={{ alignSelf: 'center', paddingVertical: 8 }} hitSlop={8}>
              <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>Skip for now</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  );
}

// seasons: normalized season list (season_number, episode_count, posterUrl),
// see normalizeSeasons in services/seasonRatings.js.
// initialSeasonRatings: { [seasonNumber]: value }, present when continuing or
// editing a rating that was already given per season.
// newSeasonNumbers: season numbers not rated yet. When present, only those
// are shown open by default and the already rated ones sit behind an "Already
// rated" toggle. Their values are still seeded into `ratings` either way.
// avgEpisodeMinutes: typical episode length, for the watch time shown per
// season and for what this save adds to the person's watch time.
export default function SeasonRatingModal({
  visible, seasons, initialSeasonRatings, newSeasonNumbers, onSubmit, onCancel,
  avgEpisodeMinutes = 42,
  initialVisibility = 'everyone', initialVisibilityUserIds = [],
}) {
  const colors = useThemeColors();
  const [ratings, setRatings] = useState({});
  const [expanded, setExpanded] = useState(null);
  const [oldSeasonsExpanded, setOldSeasonsExpanded] = useState(false);
  const [celebrate, setCelebrate] = useState(false);
  const celebratedRef = useRef(false);
  const advanceTimer = useRef(null);
  // Same Privacy flow as RateModal.js (see that file for the fuller
  // explanation), a show rated season-by-season gets the exact same
  // "additional settings" entry point and push/pop screens as a
  // single-rating title.
  const [screen, setScreen] = useState('rate');
  const [visibility, setVisibility] = useState(initialVisibility);
  const [visibilityUserIds, setVisibilityUserIds] = useState(initialVisibilityUserIds);
  const [friends, setFriends] = useState([]);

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
  const navigateTo = (next, direction) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    screenSlideX.value = direction * 28;
    screenOpacity.value = 0;
    setScreen(next);
    screenSlideX.value = withTiming(0, { duration: 260 });
    screenOpacity.value = withTiming(1, { duration: 220 });
  };

  const hasNewSeasons = !!newSeasonNumbers?.length;
  const newSeasonSet = useMemo(() => new Set(newSeasonNumbers || []), [newSeasonNumbers]);
  const newSeasons = hasNewSeasons && seasons ? seasons.filter((s) => newSeasonSet.has(s.season_number)) : (seasons || []);
  const oldSeasons = hasNewSeasons && seasons ? seasons.filter((s) => !newSeasonSet.has(s.season_number)) : [];

  useEffect(() => {
    if (!visible) return;
    setRatings(initialSeasonRatings || {});
    setOldSeasonsExpanded(false); // collapsed again each time this reopens
    setScreen('rate');
    setVisibility(initialVisibility);
    setVisibilityUserIds(initialVisibilityUserIds);
    setCelebrate(false);
    celebratedRef.current = false;
    // Start with the first season that still needs a score open.
    const firstOpen = (seasons || []).find((s) => (newSeasonNumbers?.length ? newSeasonSet.has(s.season_number) : true)
      && (initialSeasonRatings || {})[s.season_number] == null);
    setExpanded(firstOpen ? firstOpen.season_number : null);
  }, [visible, initialSeasonRatings]);

  useEffect(() => () => { if (advanceTimer.current) clearTimeout(advanceTimer.current); }, []);

  const values = Object.values(ratings).filter((v) => v != null);
  const total = seasons ? seasons.length : 0;
  const allRated = !!seasons && values.length === total;
  const initialKeys = Object.keys(initialSeasonRatings || {});
  const continuing = initialKeys.length > 0;
  // Any number of seasons can be saved, not only every season. Saving needs
  // at least one season rated and something different from what is already
  // stored (so reopening a partial rating and tapping save does nothing).
  const changed = JSON.stringify(ratings) !== JSON.stringify(initialSeasonRatings || {});
  const canSubmit = values.length >= 1 && changed;
  const average = values.length > 0
    ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10
    : null;
  const newlyRated = (seasons || []).filter((s) => ratings[s.season_number] != null && !initialKeys.includes(String(s.season_number)));
  const addedMinutes = newlyRated.reduce((sum, s) => sum + (s.episode_count || 0) * avgEpisodeMinutes, 0);

  // Closing the finished show with a little celebration, once per opening.
  useEffect(() => {
    if (allRated && changed && !celebratedRef.current) {
      celebratedRef.current = true;
      setCelebrate(true);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const t = setTimeout(() => setCelebrate(false), 2400);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [allRated, changed]);

  const pick = (season, n) => {
    Haptics.selectionAsync();
    const next = { ...ratings, [season.season_number]: n };
    setRatings(next);
    // Move on to the next season that still has no score, after a beat so the
    // chosen score is seen first. Nothing left means just close the picker.
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
    advanceTimer.current = setTimeout(() => {
      const after = newSeasons.find((s) => s.season_number > season.season_number && next[s.season_number] == null)
        || newSeasons.find((s) => next[s.season_number] == null);
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setExpanded(after ? after.season_number : null);
    }, 280);
  };

  const toggle = (season) => {
    Haptics.selectionAsync();
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpanded((cur) => (cur === season.season_number ? null : season.season_number));
  };

  const skip = (season) => {
    Haptics.selectionAsync();
    const after = newSeasons.find((s) => s.season_number > season.season_number && ratings[s.season_number] == null);
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpanded(after ? after.season_number : null);
  };

  const submit = () => {
    if (!canSubmit) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onSubmit({
      stars: average,
      seasonRatings: ratings,
      visibility,
      visibilityUserIds: (visibility === 'exceptList' || visibility === 'onlyList') ? visibilityUserIds : [],
    });
  };

  if (!seasons) return null;

  const submitLabel = !canSubmit
    ? (values.length === 0 ? 'Rate a season to start' : 'Nothing new to save')
    : allRated
      ? (continuing ? 'Finish rating' : 'Submit rating')
      : continuing
        ? `Save ${newlyRated.length} new season${newlyRated.length === 1 ? '' : 's'}`
        : `Save ${values.length} of ${total} seasons`;

  const renderCard = (season) => (
    <SeasonCard
      key={season.season_number}
      season={season}
      value={ratings[season.season_number] ?? null}
      expanded={expanded === season.season_number}
      onToggle={() => toggle(season)}
      onPick={(n) => pick(season, n)}
      onSkip={() => skip(season)}
      avgMinutes={avgEpisodeMinutes}
      colors={colors}
    />
  );

  return (
    <Modal visible={visible} transparent animationType="fade">
      <BlurView intensity={40} tint="dark" style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <ReanimatedView.View style={screenAnimStyle}>
            {screen === 'rate' && (
              <>
                <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text, textAlign: 'center', marginBottom: 4 }}>
                  {continuing ? 'Continue rating' : 'Rate your seasons'}
                </Text>
                <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, textAlign: 'center', marginBottom: 14 }}>
                  {continuing
                    ? `${initialKeys.length} of ${total} seasons done. Add the rest whenever you like.`
                    : 'Rate the seasons you have watched. Skipped ones can wait.'}
                </Text>

                <ScrollView style={{ maxHeight: 340 }} showsVerticalScrollIndicator={false}>
                  {newSeasons.map(renderCard)}

                  {hasNewSeasons && oldSeasons.length > 0 && (
                    <View>
                      <TouchableOpacity
                        onPress={() => { Haptics.selectionAsync(); setOldSeasonsExpanded((v) => !v); }}
                        style={styles.oldSeasonsToggle}
                      >
                        <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.textSecondary }}>
                          {oldSeasonsExpanded ? 'Hide' : 'Show'} already rated ({oldSeasons.length})
                        </Text>
                        {oldSeasonsExpanded
                          ? <ChevronUp size={14} color={colors.textSecondary} />
                          : <ChevronDown size={14} color={colors.textSecondary} />}
                      </TouchableOpacity>
                      {oldSeasonsExpanded && oldSeasons.map(renderCard)}
                    </View>
                  )}
                </ScrollView>

                <View style={[styles.summary, { borderTopColor: colors.border }]}>
                  <AnimatedProgressBar progress={total ? values.length / total : 0} colors={colors} trackHeight={8} />
                  <View style={styles.summaryRow}>
                    <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.textSecondary }}>
                      {allRated ? 'All seasons rated' : `${values.length} of ${total} seasons`}
                    </Text>
                    {average != null && (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <Star size={14} color={colors.secondary} fill={colors.secondary} />
                        <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.primary }}>{average.toFixed(1)}</Text>
                      </View>
                    )}
                  </View>
                  {addedMinutes > 0 && (
                    <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 2 }}>
                      +{formatMinutes(addedMinutes)} added to your watch time
                    </Text>
                  )}
                </View>

                {/* Same unobtrusive entry point as RateModal.js */}
                <View style={{ marginTop: SPACING.sm, alignItems: 'center' }}>
                  <TouchableOpacity
                    onPress={() => navigateTo('privacy', 1)}
                    activeOpacity={0.7}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6 }}
                  >
                    <View
                      style={{
                        width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
                        backgroundColor: visibility !== 'everyone' ? colors.primary : `${colors.textSecondary}26`,
                      }}
                    >
                      <Lock size={11} color={visibility !== 'everyone' ? '#fff' : colors.textSecondary} />
                    </View>
                    <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>Additional settings</Text>
                  </TouchableOpacity>
                </View>

                <PressScale
                  onPress={submit}
                  style={[styles.submitBtn, { backgroundColor: canSubmit ? (allRated ? colors.success : colors.primary) : colors.border, opacity: canSubmit ? 1 : 0.7 }]}
                >
                  <Check size={18} color="#fff" />
                  <Text style={styles.submitBtnText}>{submitLabel}</Text>
                </PressScale>

                <PressScale onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onCancel(); }} style={styles.cancelLink} scaleTo={0.95}>
                  <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption }}>Cancel</Text>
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
        </View>
        {celebrate && <Confetti />}
      </BlurView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.30)', justifyContent: 'center', padding: 24 },
  card: { borderRadius: RADIUS.xl, padding: 20, borderWidth: 1 },
  seasonCard: { borderRadius: RADIUS.lg, borderWidth: 1, padding: 10, marginBottom: 10 },
  seasonHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  poster: { width: 38, height: 56, borderRadius: 6 },
  scorePill: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 10, paddingVertical: 5, borderRadius: RADIUS.pill,
  },
  dotRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  dot: { width: 42, height: 42, borderRadius: 21, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  oldSeasonsToggle: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 10, marginBottom: SPACING.sm,
  },
  summary: { borderTopWidth: 1, paddingTop: 14, marginTop: 4 },
  summaryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  submitBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderRadius: 16, paddingVertical: 14, marginTop: 12,
  },
  submitBtnText: { color: '#fff', ...TYPOGRAPHY.bodyBold },
  cancelLink: { marginTop: 12, alignSelf: 'center' },
});
