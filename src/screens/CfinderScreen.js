import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, TouchableOpacity, ScrollView, Animated, FlatList, StyleSheet,
} from 'react-native';
// The core react-native SafeAreaView doesn't actually apply safe-area
// insets on Android (effectively an iOS-only no-op there) — this screen
// has no navigator header of its own (headerShown: false) to fall back
// on, so its custom top row was rendering straight under the status bar
// on Android. react-native-safe-area-context's version works correctly
// cross-platform and is a drop-in replacement — no other changes needed.
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import * as Icons from 'lucide-react-native';
import { ArrowLeft, Check, Share2, RotateCcw, ListVideo } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { runMorph } from '../components/CardMorph';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, RADIUS, SPACING, shadow } from '../theme/tokens';
import { auth } from '../services/firebase';
import { CFINDER_STEPS } from '../data/cfinderQuestions';
import {
  checkCfinderUsage, recordCfinderUsage, runCfinderSearch, shareCfinderResult,
  ensureContentForTmdbItem, saveCfinderRun, dismissCfinderPicks, CFINDER_DAILY_LIMIT, tagStep,
} from '../services/cfinder';
import { recordCfinderUse, evaluateBadgeProgress } from '../services/badges';
import Buttercup from '../components/Buttercup';
import EngagingSlider from '../components/EngagingSlider';
import CfinderThinkingOverlay from '../components/CfinderThinkingOverlay';
import CfinderResultCard from '../components/CfinderResultCard';
import ChatPickerModal from '../components/ChatPickerModal';
import SimpleToast from '../components/SimpleToast';

const MOOD_LABELS = Object.fromEntries(
  CFINDER_STEPS.find((s) => s.key === 'mood').options.map((o) => [o.value, o.label])
);

// Playful reaction per step, just for personality — not tied to correctness
// of the answer, just keeps Buttercup feeling present through the flow.
const STEP_POSES = ['pointing', 'thinking', 'happy', 'pointing', 'thinking', 'happy', 'pointing', 'excited', 'proud'];

export default function CfinderScreen({ navigation }) {
  const colors = useThemeColors();
  const user = auth.currentUser;

  const [phase, setPhase] = useState('checking'); // checking | limit | quiz | thinking | thinking-exit | results
  const [usage, setUsage] = useState(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [answers, setAnswers] = useState({ pickCount: 6 });
  const [results, setResults] = useState(null);
  const [chatPickerVisible, setChatPickerVisible] = useState(false);
  const [toast, setToast] = useState(null);
  const [selectedIds, setSelectedIds] = useState(null); // null = not in select mode; Set(tmdbId) while active

  const fade = useRef(new Animated.Value(1)).current;
  const slideX = useRef(new Animated.Value(0)).current;

  const steps = useMemo(
    () => CFINDER_STEPS.filter((s) => !(s.movieOnly && answers.mediaType === 'tv')),
    [answers.mediaType]
  );
  const step = steps[stepIndex];

  useEffect(() => {
    if (!user?.uid) return;
    checkCfinderUsage(user.uid, user.email).then((res) => {
      setUsage(res);
      setPhase(res.allowed ? 'quiz' : 'limit');
    }).catch(() => setPhase('quiz'));
  }, [user?.uid]);

  const isTransitioningRef = useRef(false); // brief debounce only — see changeStep

  // stepIndex changes happen synchronously here, NOT inside an
  // Animated.timing(...).start() completion callback like before — those
  // callbacks aren't guaranteed to always fire on every device/RN version,
  // and when one didn't, isTransitioningRef stayed stuck `true` forever,
  // silently swallowing every future tap on Back (and Next) with zero
  // visual sign anything was wrong. Now the step advances immediately and
  // the animation is purely cosmetic (fade+slide in from off-position),
  // so navigation can never depend on an animation actually finishing.
  // The debounce below self-clears on a plain timer instead of an
  // animation callback, so it can't get stuck either.
  const changeStep = (delta) => {
    if (isTransitioningRef.current) return;
    isTransitioningRef.current = true;
    fade.setValue(0);
    slideX.setValue(delta > 0 ? 24 : -24);
    setStepIndex((i) => i + delta);
    setTimeout(() => { isTransitioningRef.current = false; }, 260);
  };

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fade, { toValue: 1, duration: 200, useNativeDriver: true }),
      Animated.timing(slideX, { toValue: 0, duration: 200, useNativeDriver: true }),
    ]).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepIndex]);

  const selectOption = (key, value) => {
    Haptics.selectionAsync();
    const next = { ...answers, [key]: value };
    setAnswers(next);
    // Computed against the steps list THIS answer will actually produce
    // (e.g. answering the "movie or TV?" question with "TV" immediately
    // drops movie-only questions from the list), not the possibly-stale
    // `steps` closed over from this render.
    const nextSteps = CFINDER_STEPS.filter((s) => !(s.movieOnly && next.mediaType === 'tv'));
    if (stepIndex < nextSteps.length - 1) {
      setTimeout(() => changeStep(1), 220);
    }
  };

  const goBack = () => {
    Haptics.selectionAsync();
    if (stepIndex === 0) {
      navigation.goBack();
      return;
    }
    changeStep(-1);
  };

  const runSearch = async () => {
    if (!user?.uid) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const fresh = await checkCfinderUsage(user.uid, user.email);
    if (!fresh.allowed) {
      setUsage(fresh);
      setPhase('limit');
      return;
    }
    setPhase('thinking');
    try {
      const [res] = await Promise.all([
        tagStep('runCfinderSearch', runCfinderSearch(user.uid, answers)),
        tagStep('recordCfinderUsage', recordCfinderUsage(user.uid, user.email)),
        // Minimum thinking-time so the overlay never just flashes by —
        // makes the "working hard for you" feeling land even when TMDb
        // responds fast.
        new Promise((resolve) => setTimeout(resolve, 2600)),
      ]);
      setResults(res);
      recordCfinderUse(user.uid).then((stats) => stats && evaluateBadgeProgress(user.uid, stats)).catch(() => {});
      // Kept around for 5 days so the person who ran it (not just anyone
      // they shared it with) can find these again from Home — see
      // "Your Cfinder Recommendations" there.
      saveCfinderRun(user.uid, { answers, picks: res.picks }).catch(() => {});
      // Brief "thinking-exit" phase so CfinderThinkingOverlay gets to play
      // its fade-out (see its `visible` prop) instead of results appearing
      // as a hard cut the instant data lands.
      setPhase('thinking-exit');
      setTimeout(() => setPhase('results'), 300);
    } catch (err) {
      // Previously this was a bare `catch {}` — the actual error was
      // thrown away, so a search that kept failing gave no way to tell
      // why (and looked identical to someone just tapping the button
      // again). Logged AND shown in the toast now — the real error text
      // (not a generic guess) is what actually tells us whether this is
      // TMDb, Firestore, or something else, since it wasn't reproducible
      // from just "it goes back to the quiz."
      console.warn('Cfinder: runSearch failed', err);
      setToast({
        icon: 'AlertTriangle',
        title: "Couldn't get picks",
        subtitle: err?.message ? String(err.message) : 'Unknown error — check your connection and try again.',
      });
      setPhase('quiz');
    }
  };

  // Multi-select "don't recommend again" — long-press enters select mode
  // and selects that card; tapping others while active toggles them; the
  // bottom bar confirms or cancels. Single-card dismiss (the X button on
  // each card, handled inside CfinderResultCard) uses the same
  // removeFromResults path via onDismissed below, just skipping the
  // selection step entirely.
  const removeFromResults = (tmdbIds) => {
    const idSet = new Set(tmdbIds.map(String));
    setResults((prev) => (prev ? { ...prev, picks: prev.picks.filter((p) => !idSet.has(String(p.tmdbId))) } : prev));
  };

  const handleLongPressCard = (tmdbId) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setSelectedIds(new Set([tmdbId]));
  };

  const handleToggleSelect = (tmdbId) => {
    Haptics.selectionAsync();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(tmdbId)) next.delete(tmdbId); else next.add(tmdbId);
      return next;
    });
  };

  const handleConfirmDismiss = () => {
    if (!selectedIds || selectedIds.size === 0) return;
    const ids = [...selectedIds];
    removeFromResults(ids);
    if (user?.uid) dismissCfinderPicks(user.uid, ids).catch(() => {});
    setSelectedIds(null);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const startOver = async () => {
    Haptics.selectionAsync();
    // Re-check the limit BEFORE going back into the quiz — previously this
    // just reset straight to the quiz, so on a 4th run someone would
    // answer all 9 questions again only to be told "out of runs" at the
    // very last step. Since "Start Over" happens without leaving/
    // remounting the screen, the original mount-time check goes stale the
    // moment a run actually completes.
    if (user?.uid) {
      const fresh = await checkCfinderUsage(user.uid, user.email);
      setUsage(fresh);
      if (!fresh.allowed) {
        setPhase('limit');
        return;
      }
    }
    setAnswers({ pickCount: 6 });
    setStepIndex(0);
    setResults(null);
    setPhase('quiz');
  };

  const openDetail = async (item, open) => {
    if (!user?.uid) return;
    Haptics.selectionAsync();
    // With `open` (card-morph) the lookup runs in parallel with the animation.
    await runMorph(open, async () => {
      try {
        const contentId = await ensureContentForTmdbItem(item, user.uid);
        return () => navigation.navigate('ContentDetail', { contentId, morph: !!open });
      } catch (err) {
        return null;
      }
    });
  };

  const handleShareSelect = async (chatId, chatMeta) => {
    setChatPickerVisible(false);
    if (!user?.uid || !results?.picks?.length) return;
    try {
      await shareCfinderResult({
        chatId,
        senderId: user.uid,
        senderName: user.displayName || 'Someone',
        senderPhotoURL: user.photoURL || null,
        answers,
        picks: results.picks,
      });
      setToast({ icon: 'Send', title: 'Shared!', subtitle: `Sent to ${chatMeta?.title || 'the chat'} — visible for 5 days.` });
    } catch {
      setToast({ icon: 'AlertTriangle', title: "Couldn't share", subtitle: 'Give it another try in a moment.' });
    }
  };

  // ---- Limit reached ----
  if (phase === 'limit') {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: SPACING.xl }}>
        <Buttercup size={90} pose="sleepy" />
        <Text style={{ fontFamily: 'Fredoka-SemiBold', fontSize: 19, color: colors.text, textAlign: 'center', marginTop: 20 }}>
          That's your Cfinder runs for today
        </Text>
        <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.textSecondary, textAlign: 'center', marginTop: SPACING.sm, lineHeight: 19, maxWidth: 280 }}>
          You've used all {CFINDER_DAILY_LIMIT} picks. {usage?.resetLabel ? `Resets in ${usage.resetLabel}.` : 'Come back later for more.'}
        </Text>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          activeOpacity={0.85}
          style={{ marginTop: 22, backgroundColor: colors.primary, borderRadius: 14, paddingVertical: SPACING.md, paddingHorizontal: SPACING.lg }}
        >
          <Text style={{ color: '#fff', ...TYPOGRAPHY.bodySmallBold }}>Back to Explore</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  // ---- Thinking ----
  if (phase === 'thinking') {
    return <CfinderThinkingOverlay />;
  }
  if (phase === 'thinking-exit') {
    return <CfinderThinkingOverlay visible={false} />;
  }

  // ---- Checking usage ----
  if (phase === 'checking' || !step) {
    return <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} />;
  }

  // ---- Results ----
  if (phase === 'results' && results) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
        <SimpleToast message={toast} onClose={() => setToast(null)} />
        <FlatList
          data={results.picks}
          keyExtractor={(item) => item.tmdbId}
          numColumns={2}
          columnWrapperStyle={{ justifyContent: 'space-between' }}
          contentContainerStyle={{ padding: 20, paddingBottom: SPACING.xxl }}
          ListHeaderComponent={
            <View style={{ marginBottom: 18 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={8}>
                  <ArrowLeft size={20} color={colors.text} />
                </TouchableOpacity>
                <Buttercup size={40} pose="cheering" />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: 'Fredoka-SemiBold', fontSize: 19, color: colors.text }}>Tonight's picks</Text>
                  <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>
                    {MOOD_LABELS[answers.mood]} · {answers.mediaType === 'tv' ? 'TV' : 'Movie'} night
                  </Text>
                </View>
              </View>

              {results.foundFewer && (
                <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: SPACING.sm }}>
                  Found {results.picks.length} solid matches — narrower than the {results.requestedCount} you asked for, but every one fits.
                </Text>
              )}

              <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                <TouchableOpacity
                  onPress={() => setChatPickerVisible(true)}
                  activeOpacity={0.85}
                  style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: colors.primary, borderRadius: 12, paddingVertical: 11 }}
                >
                  <Share2 size={15} color="#fff" />
                  <Text style={{ color: '#fff', ...TYPOGRAPHY.captionBold }}>Share picks</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={startOver}
                  activeOpacity={0.85}
                  style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingVertical: 11 }}
                >
                  <RotateCcw size={14} color={colors.textSecondary} />
                  <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.captionBold }}>Start over</Text>
                </TouchableOpacity>
              </View>
            </View>
          }
          renderItem={({ item }) => (
            <CfinderResultCard
              item={item}
              onOpenDetail={openDetail}
              moodLabel={MOOD_LABELS[answers.mood]}
              selectMode={!!selectedIds}
              selected={!!selectedIds?.has(item.tmdbId)}
              onToggleSelect={handleToggleSelect}
              onLongPressCard={handleLongPressCard}
              onDismissed={(tmdbId) => removeFromResults([tmdbId])}
            />
          )}
          ListEmptyComponent={
            <View style={{ alignItems: 'center', paddingTop: 40 }}>
              <Buttercup size={70} pose="sleepy" />
              <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, marginTop: 10, textAlign: 'center' }}>
                Couldn't find a great match for that exact combo — try loosening a filter or two.
              </Text>
            </View>
          }
        />
        {selectedIds && (
          <View style={[styles.selectBar, { backgroundColor: colors.surface, borderColor: colors.border }, shadow(colors, 'float')]}>
            <TouchableOpacity onPress={() => setSelectedIds(null)} hitSlop={8}>
              <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.captionBold }}>Cancel</Text>
            </TouchableOpacity>
            <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption }}>{selectedIds.size} selected</Text>
            <TouchableOpacity
              onPress={handleConfirmDismiss}
              disabled={selectedIds.size === 0}
              style={{
                flexDirection: 'row', alignItems: 'center', gap: 6,
                backgroundColor: colors.lost, borderRadius: RADIUS.pill,
                paddingVertical: 8, paddingHorizontal: 14,
                opacity: selectedIds.size === 0 ? 0.5 : 1,
              }}
            >
              <Text style={{ color: '#fff', ...TYPOGRAPHY.captionBold }}>Don't recommend</Text>
            </TouchableOpacity>
          </View>
        )}
        <ChatPickerModal visible={chatPickerVisible} onClose={() => setChatPickerVisible(false)} onSelect={handleShareSelect} />
      </SafeAreaView>
    );
  }

  // ---- Quiz ----
  const progress = (stepIndex + 1) / steps.length;
  const isLastStep = stepIndex === steps.length - 1;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* The failure toast previously only rendered in the 'results' phase
          branch above — but a failed search sends phase back to 'quiz',
          not 'results', so the toast state was being set on every failure
          and never actually shown. That's why this used to look like a
          silent, unexplained bounce back to "how many picks?" instead of
          a visible error. */}
      <SimpleToast message={toast} onClose={() => setToast(null)} />
      <View style={{ paddingHorizontal: 20, paddingTop: SPACING.sm }}>
        {/* Back icon, "Back" label, progress bar height, and step-count
            text are all ~20% larger than their original sizes, per
            request (20→24, 13→16, 6→7, 11→13). */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.md, marginBottom: 14 }}>
          <TouchableOpacity onPress={goBack} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.xs }}>
            <ArrowLeft size={24} color={colors.text} />
            <Text style={{ fontFamily: 'Nunito-Bold', fontSize: 16, color: colors.text }}>Back</Text>
          </TouchableOpacity>
          <View style={{ flex: 1, height: 7, borderRadius: RADIUS.pill, backgroundColor: colors.surface, overflow: 'hidden' }}>
            <Animated.View style={{ width: `${progress * 100}%`, height: '100%', backgroundColor: colors.primary, borderRadius: RADIUS.pill }} />
          </View>
          <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.textSecondary }}>{stepIndex + 1}/{steps.length}</Text>
        </View>
        {usage && (
          <Text style={{ ...TYPOGRAPHY.micro, color: colors.textSecondary, marginBottom: SPACING.sm }}>
            {usage.unlimited
              ? 'Unlimited Cfinder runs (developer access)'
              : `${usage.remaining} of ${CFINDER_DAILY_LIMIT} Cfinder run${usage.remaining === 1 ? '' : 's'} left today`}
          </Text>
        )}
      </View>

      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: SPACING.lg, paddingBottom: SPACING.xl }} keyboardShouldPersistTaps="handled">
        <Animated.View style={{ opacity: fade, transform: [{ translateX: slideX }], flex: 1 }}>
          <View style={{ alignItems: 'center', marginTop: SPACING.md, marginBottom: 22 }}>
            <Buttercup size={64} pose={STEP_POSES[stepIndex % STEP_POSES.length]} />
            <Text style={{ fontFamily: 'Fredoka-SemiBold', fontSize: 21, color: colors.text, textAlign: 'center', marginTop: 14 }}>
              {step.question}
            </Text>
          </View>

          {step.type === 'single' && (
            <View style={{ gap: 10 }}>
              {step.options.map((opt) => {
                const Icon = Icons[opt.icon] || Icons.Circle;
                const active = answers[step.key] === opt.value;
                return (
                  <TouchableOpacity
                    key={String(opt.value)}
                    onPress={() => selectOption(step.key, opt.value)}
                    activeOpacity={0.85}
                  >
                    <LinearGradient
                      colors={active ? [colors.primary, colors.secondary || colors.primary] : [colors.surface, colors.surface]}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 0 }}
                      style={[
                        styles.optionRow,
                        { borderColor: active ? 'transparent' : colors.border },
                      ]}
                    >
                      <Icon size={18} color={active ? '#fff' : colors.textSecondary} />
                      <Text style={{ flex: 1, ...TYPOGRAPHY.bodySmallBold, color: active ? '#fff' : colors.text }}>
                        {opt.label}
                      </Text>
                      {active && <Check size={16} color="#fff" />}
                    </LinearGradient>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {step.type === 'slider' && (
            <View style={{ alignItems: 'center', marginTop: SPACING.sm }}>
              <EngagingSlider
                value={answers.pickCount ?? step.default}
                onChange={(v) => setAnswers((prev) => ({ ...prev, pickCount: v }))}
                min={step.min}
                max={step.max}
                step={1}
                icon={ListVideo}
                getLabel={(v) => `${Math.round(v)} pick${Math.round(v) === 1 ? '' : 's'} tonight`}
              />

              <TouchableOpacity
                onPress={runSearch}
                activeOpacity={0.88}
                style={{ marginTop: 20, width: '100%' }}
              >
                <LinearGradient
                  colors={[colors.primary, colors.secondary || colors.primary]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.cta}
                >
                  <Text style={{ color: '#fff', ...TYPOGRAPHY.bodyBold }}>Find my picks</Text>
                </LinearGradient>
              </TouchableOpacity>
            </View>
          )}
        </Animated.View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  optionRow: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md,
    borderRadius: 14, borderWidth: 1, paddingVertical: 14, paddingHorizontal: SPACING.base,
  },
  cta: { borderRadius: 15, paddingVertical: 15, alignItems: 'center' },
  selectBar: {
    position: 'absolute', left: SPACING.lg, right: SPACING.lg, bottom: SPACING.lg,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderRadius: RADIUS.card, borderWidth: 1, paddingVertical: 12, paddingHorizontal: 16,
  },
});
