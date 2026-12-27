import React, { useEffect, useState, useMemo, useRef } from 'react';
import { Modal, View, Text, ScrollView, TouchableOpacity, StyleSheet, LayoutAnimation } from 'react-native';
import ReanimatedView, { useSharedValue, useAnimatedStyle, withTiming, FadeInRight } from 'react-native-reanimated';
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
// One season at a time: a strip of posters on top, its score pad below. There
// is no nested scrolling, so the score buttons can never be cut off.
function SeasonStage({ season, value, onPick, onSkip, avgMinutes, colors }) {
  const episodes = season.episode_count || 0;
  const runtime = formatMinutes(episodes * avgMinutes);
  return (
    <ReanimatedView.View key={season.season_number} entering={FadeInRight.duration(180)}>
      <Text style={{ ...TYPOGRAPHY.title, color: colors.text, textAlign: 'center' }}>Season {season.season_number}</Text>
      <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, textAlign: 'center' }}>
        {episodes > 0 ? `${episodes} ep${episodes === 1 ? '' : 's'}` : ''}{episodes > 0 && runtime ? ' \u00B7 ' : ''}{runtime}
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
        <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.textSecondary }}>{value == null ? 'Skip this season' : 'Next season'}</Text>
      </TouchableOpacity>
    </ReanimatedView.View>
  );
}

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

  const allSeasons = [...newSeasons, ...oldSeasons];
  const current = allSeasons.find((x) => x.season_number === expanded) || allSeasons[0];
  const stripRef = useRef(null);

  const select = (number) => {
    Haptics.selectionAsync();
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
    setExpanded(number);
    const index = allSeasons.findIndex((x) => x.season_number === number);
    stripRef.current?.scrollTo({ x: Math.max(0, (index - 2) * 58), animated: true });
  };

  const pick = (season, n) => {
    Haptics.selectionAsync();
    const next = { ...ratings, [season.season_number]: n };
    setRatings(next);
    // Keep showing this season when there is nothing left to move to.
    setExpanded(season.season_number);
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
    advanceTimer.current = setTimeout(() => {
      const after = newSeasons.find((x) => x.season_number > season.season_number && next[x.season_number] == null)
        || newSeasons.find((x) => next[x.season_number] == null);
      if (after) select(after.season_number);
    }, 220);
  };

  const skip = (season) => {
    const index = allSeasons.findIndex((x) => x.season_number === season.season_number);
    select(allSeasons[(index + 1) % allSeasons.length].season_number);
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

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent>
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

                <ScrollView
                  ref={stripRef}
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 10, paddingBottom: 14 }}
                >
                  {allSeasons.map((season) => {
                    const n = season.season_number;
                    const active = current?.season_number === n;
                    return (
                      <PressScale key={n} onPress={() => select(n)} style={{ alignItems: 'center' }} scaleTo={0.94}>
                        <View style={[styles.thumb, { borderColor: active ? colors.primary : 'transparent', backgroundColor: colors.bg }]}>
                          {season.posterUrl ? (
                            <Image source={{ uri: season.posterUrl }} style={styles.poster} contentFit="cover" cachePolicy="memory-disk" />
                          ) : (
                            <View style={[styles.poster, { alignItems: 'center', justifyContent: 'center' }]}>
                              <Tv size={16} color={colors.textSecondary} />
                            </View>
                          )}
                        </View>
                        <Text style={{ ...TYPOGRAPHY.captionBold, color: ratings[n] != null ? colors.primary : colors.textSecondary }}>
                          S{n}{ratings[n] != null ? ` \u00B7 ${ratings[n]}` : ''}
                        </Text>
                      </PressScale>
                    );
                  })}
                </ScrollView>
                {current && (
                  <SeasonStage
                    season={current}
                    value={ratings[current.season_number] ?? null}
                    onPick={(n) => pick(current, n)}
                    onSkip={() => skip(current)}
                    avgMinutes={avgEpisodeMinutes}
                    colors={colors}
                  />
                )}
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
                    <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>{visibility === 'everyone' ? 'Visible to everyone' : visibility === 'none' ? 'Only you' : 'Limited audience'} · Change</Text>
                  </TouchableOpacity>
                </View>

                <PressScale
                  onPress={submit}
                  style={[styles.submitBtn, { backgroundColor: canSubmit ? (allRated ? colors.success : colors.primary) : colors.border, opacity: canSubmit ? 1 : 0.7 }]}
                >
                  <Check size={18} color="#fff" />
                  <Text style={styles.submitBtnText}>{submitLabel}</Text>
                </PressScale>

                <PressScale onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onCancel(); }} style={[styles.cancelLink, { backgroundColor: colors.bg }]} scaleTo={0.97}>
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
        </View>
        {celebrate && <Confetti />}
      </BlurView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.30)', justifyContent: 'flex-end' },
  card: { borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingBottom: 32, maxHeight: '92%' },
  seasonCard: { borderRadius: RADIUS.lg, borderWidth: 0, padding: 10, marginBottom: 10 },
  seasonHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  poster: { width: 38, height: 56, borderRadius: 6 },
  scorePill: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 10, paddingVertical: 5, borderRadius: RADIUS.pill,
  },
  dotRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 },
  dot: { width: 56, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  thumb: { borderWidth: 2, borderRadius: 9, padding: 2, marginBottom: 4 },
  skip: { alignSelf: 'center', minHeight: 40, paddingHorizontal: 20, justifyContent: 'center' },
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
  cancelLink: { marginTop: 10, minHeight: 52, borderRadius: 16, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
});
