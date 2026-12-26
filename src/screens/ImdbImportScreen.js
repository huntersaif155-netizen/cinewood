import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, ScrollView, Switch,
  ActivityIndicator, Animated, BackHandler, Alert, InteractionManager,
} from 'react-native';
import {
  Star, Bookmark, FileText, XCircle, CloudUpload, AlertTriangle,
  CheckCircle2, ChevronLeft,
} from 'lucide-react-native';
import LottieView from 'lottie-react-native';
import * as Haptics from 'expo-haptics';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { auth } from '../services/firebase';
import { analyzeImdbCsv, mergeImdbRecords, runImdbImport } from '../services/imdbImport';
import { checkImportCooldown } from '../services/rateLimiter';
import { startImportBadgeWindow } from '../services/badges';
import Buttercup from '../components/Buttercup';

const DEEP_SEARCH_ANIMATION = require('../assets/animations/deep-search.json');

const STATUS_MESSAGES = [
  'Importing your IMDb library...',
  'Matching movies...',
  'Syncing ratings...',
  'Syncing watchlist...',
  'Almost done...',
  'Finalizing your library...',
];

const SLOT_META = {
  ratings: {
    label: 'Ratings',
    description: 'From IMDb → Your Ratings → ⋯ → Export',
    icon: Star,
  },
  watchlist: {
    label: 'Watchlist',
    description: 'From IMDb → Your Watchlist → ⋯ → Export',
    icon: Bookmark,
  },
};

function FileSlotCard({ slot, file, error, picking, onPick, onClear, colors }) {
  const meta = SLOT_META[slot];
  const MetaIcon = meta.icon;
  return (
    <View style={[styles.slotCard, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
      <View style={styles.slotHeader}>
        <View style={[styles.slotIconWrap, { backgroundColor: colors.bg, borderColor: colors.separator }]}>
          <MetaIcon size={16} color={colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 15, color: colors.text, fontFamily: 'Nunito-Bold' }}>{meta.label} CSV</Text>
          <Text style={{ fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito' }}>{meta.description}</Text>
        </View>
      </View>

      {file ? (
        <View style={[styles.filePickedRow, { backgroundColor: colors.bg }]}>
          <FileText size={16} color={colors.success} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 13, color: colors.text, fontFamily: 'Nunito' }} numberOfLines={1}>
              {file.fileName}
            </Text>
            <Text style={{ fontSize: 13, color: colors.success, fontFamily: 'Nunito' }}>
              {file.count} {slot === 'ratings' ? 'rating' : 'watchlist item'}{file.count === 1 ? '' : 's'} found
            </Text>
          </View>
          <TouchableOpacity onPress={() => onClear(slot)} hitSlop={8}>
            <XCircle size={20} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>
      ) : (
        <TouchableOpacity
          style={[styles.pickButton, { borderColor: `${colors.primary}4D` }]}
          activeOpacity={0.75}
          onPress={() => onPick(slot)}
          disabled={picking === slot}
        >
          {picking === slot ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <>
              <CloudUpload size={16} color={colors.primary} />
              <Text style={{ fontSize: 13, color: colors.primary, fontFamily: 'Nunito-Bold' }}>
                Select {meta.label} CSV
              </Text>
            </>
          )}
        </TouchableOpacity>
      )}

      {error && (
        <View style={[styles.errorBox, { backgroundColor: `${colors.lost}1F`, borderColor: `${colors.lost}66` }]}>
          <AlertTriangle size={14} color={colors.lost} />
          <Text style={{ fontSize: 13, color: colors.lost, fontFamily: 'Nunito', flex: 1 }}>{error}</Text>
        </View>
      )}
    </View>
  );
}

export default function ImdbImportScreen({ navigation }) {
  const colors = useThemeColors();
  const [step, setStep] = useState('select'); // select | preview | importing | done

  const [ratingsFile, setRatingsFile] = useState(null);
  const [watchlistFile, setWatchlistFile] = useState(null);
  const [errors, setErrors] = useState({ ratings: null, watchlist: null });
  const [pickingSlot, setPickingSlot] = useState(null);

  const [importRatingsToggle, setImportRatingsToggle] = useState(true);
  const [importWatchlistToggle, setImportWatchlistToggle] = useState(true);

  const [progress, setProgress] = useState({ processed: 0, total: 0 });
  const [statusIndex, setStatusIndex] = useState(0);
  const [summary, setSummary] = useState(null);

  const cancelRequestedRef = useRef(false);
  const progressAnim = useRef(new Animated.Value(0)).current;
  const messageFade = useRef(new Animated.Value(1)).current;
  // Fades the whole "importing" step out just before switching to "done",
  // see startImport below, so the handoff to the results summary reads as
  // one continuous motion instead of the animation just vanishing mid-loop.
  const importingOpacity = useRef(new Animated.Value(1)).current;

  // --- Prevent accidental navigation away while importing ---
  useEffect(() => {
    const unsub = navigation.addListener('beforeRemove', (e) => {
      if (step !== 'importing') return;
      e.preventDefault();
    });
    return unsub;
  }, [navigation, step]);

  useEffect(() => {
    navigation.setOptions({
      gestureEnabled: step !== 'importing',
      headerLeft: step === 'importing' ? () => null : undefined,
    });
  }, [step, navigation]);

  useEffect(() => {
    if (step !== 'importing') return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [step]);

  // --- Rotating status messages ---
  useEffect(() => {
    if (step !== 'importing') return undefined;
    const interval = setInterval(() => {
      Animated.sequence([
        Animated.timing(messageFade, { toValue: 0, duration: 200, useNativeDriver: true }),
        Animated.timing(messageFade, { toValue: 1, duration: 200, useNativeDriver: true }),
      ]).start();
      setStatusIndex((i) => (i + 1) % STATUS_MESSAGES.length);
    }, 2000);
    return () => clearInterval(interval);
  }, [step, messageFade]);

  // --- Determinate progress bar ---
  useEffect(() => {
    const pct = progress.total > 0 ? progress.processed / progress.total : 0;
    Animated.timing(progressAnim, { toValue: pct, duration: 300, useNativeDriver: false }).start();
  }, [progress, progressAnim]);

  const pickFile = useCallback(async (slot) => {
    setErrors((e) => ({ ...e, [slot]: null }));
    setPickingSlot(slot);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          'text/csv', 'text/comma-separated-values', 'application/csv',
          'application/vnd.ms-excel', 'text/plain',
        ],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled) return;
      const asset = result.assets?.[0];
      if (!asset) return;

      if (!asset.name?.toLowerCase().endsWith('.csv')) {
        setErrors((e) => ({
          ...e,
          [slot]: 'Please select a .csv file, that\'s the format IMDb exports.',
        }));
        return;
      }

      const text = await FileSystem.readAsStringAsync(asset.uri);
      const analysis = analyzeImdbCsv(text, slot);

      if (!analysis.ok) {
        if (analysis.reason === 'wrong_kind') {
          const uploadedLabel = analysis.actualKind === 'ratings' ? 'Ratings' : 'Watchlist';
          const expectedLabel = slot === 'ratings' ? 'Ratings' : 'Watchlist';
          const fixHint = analysis.actualKind === 'ratings'
            ? 'Go to imdb.com → Your Watchlist → the ⋯ menu → Export, then upload that file here.'
            : 'Go to imdb.com → Your Ratings → the ⋯ menu → Export, then upload that file here.';
          setErrors((e) => ({
            ...e,
            [slot]: `You uploaded your ${uploadedLabel} file instead of your ${expectedLabel} file. ${fixHint}`,
          }));
        } else {
          setErrors((e) => ({
            ...e,
            [slot]: 'This doesn\'t look like an IMDb export. Upload the CSV file IMDb generates from your Ratings or Watchlist page.',
          }));
        }
        return;
      }

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const fileState = { fileName: asset.name, count: analysis.count, records: analysis.records };
      if (slot === 'ratings') { setRatingsFile(fileState); setImportRatingsToggle(true); }
      else { setWatchlistFile(fileState); setImportWatchlistToggle(true); }
    } catch (err) {
      setErrors((e) => ({ ...e, [slot]: 'Could not read that file. Please try again.' }));
    } finally {
      setPickingSlot(null);
    }
  }, []);

  const clearSlot = useCallback((slot) => {
    Haptics.selectionAsync();
    setErrors((e) => ({ ...e, [slot]: null }));
    if (slot === 'ratings') setRatingsFile(null);
    else setWatchlistFile(null);
  }, []);

  const goToPreview = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setStep('preview');
  };

  const startImport = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    const user = auth.currentUser;
    const cooldown = await checkImportCooldown(user?.uid);
    if (!cooldown.allowed) {
      const minutes = Math.ceil(cooldown.waitMs / 60000);
      Alert.alert(
        'Just imported',
        `You already ran an import recently. Try again in about ${minutes} minute${minutes === 1 ? '' : 's'}, anything new since then will still be picked up.`
      );
      return;
    }

    cancelRequestedRef.current = false;
    setProgress({ processed: 0, total: 0 });
    setStatusIndex(0);
    importingOpacity.setValue(1);
    setStep('importing');

    const merged = mergeImdbRecords(
      importRatingsToggle ? (ratingsFile?.records || []) : [],
      importWatchlistToggle ? (watchlistFile?.records || []) : [],
    );

    const result = await runImdbImport({
      userId: user?.uid,
      userName: user?.displayName || 'Someone',
      records: merged,
      importRatings: importRatingsToggle && !!ratingsFile,
      importWatchlist: importWatchlistToggle && !!watchlistFile,
      onProgress: (p) => setProgress(p),
      shouldCancel: () => cancelRequestedRef.current,
    });

    setSummary(result);
    // Smooth handoff instead of a hard cut, fade the animation/progress
    // out, then reveal the "done" summary underneath.
    await new Promise((resolve) => {
      Animated.timing(importingOpacity, {
        toValue: 0, duration: 280, useNativeDriver: true,
      }).start(resolve);
    });
    setStep('done');

    // Badges from bulk-imported ratings/watchlist items are deliberately
    // NOT reflected right away, see startImportBadgeWindow in
    // services/badges.js for why (a person who just imported a big IMDb
    // history shouldn't get hit with a wall of unlock modals the instant
    // they land in the app). Only worth opening the window if the import
    // actually added anything.
    if (user?.uid && ((result.ratingsImported || 0) > 0 || (result.watchlistImported || 0) > 0)) {
      InteractionManager.runAfterInteractions(() => {
        startImportBadgeWindow(user.uid).catch(() => {});
      });
    }
  };

  const handleCancelPress = () => {
    Alert.alert(
      'Cancel import?',
      'Anything already imported will stay in your library. The rest of your ratings and watchlist won\'t be imported.',
      [
        { text: 'Keep importing', style: 'cancel' },
        {
          text: 'Cancel import',
          style: 'destructive',
          onPress: () => { cancelRequestedRef.current = true; },
        },
      ],
    );
  };

  const finish = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    navigation.popToTop();
  };

  // ─── Step: select files ────────────────────────────────────────────────────
  if (step === 'select') {
    const canContinue = !!ratingsFile || !!watchlistFile;
    return (
      <ScrollView style={[styles.container, { backgroundColor: colors.bg }]} contentContainerStyle={{ padding: 24, paddingBottom: 32 }}>
        <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text }}>Import your IMDb library</Text>
        <Text style={{ fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito', marginTop: 4, marginBottom: 24 }}>
          Export your ratings and/or watchlist from IMDb as CSV files, then select them below.
          You can import just one or both.
        </Text>

        <FileSlotCard
          slot="ratings"
          file={ratingsFile}
          error={errors.ratings}
          picking={pickingSlot}
          onPick={pickFile}
          onClear={clearSlot}
          colors={colors}
        />
        <View style={{ height: 16 }} />
        <FileSlotCard
          slot="watchlist"
          file={watchlistFile}
          error={errors.watchlist}
          picking={pickingSlot}
          onPick={pickFile}
          onClear={clearSlot}
          colors={colors}
        />

        <TouchableOpacity
          style={[
            styles.primaryBtn,
            { marginTop: 32, backgroundColor: canContinue ? colors.primary : colors.surface },
          ]}
          activeOpacity={0.85}
          disabled={!canContinue}
          onPress={goToPreview}
        >
          <Text style={[styles.primaryBtnText, !canContinue && { color: colors.textSecondary }]}>
            Continue
          </Text>
        </TouchableOpacity>
      </ScrollView>
    );
  }

  // ─── Step: preview ─────────────────────────────────────────────────────────
  if (step === 'preview') {
    const canImport = (importRatingsToggle && ratingsFile) || (importWatchlistToggle && watchlistFile);
    return (
      <ScrollView style={[styles.container, { backgroundColor: colors.bg }]} contentContainerStyle={{ padding: 24, paddingBottom: 32 }}>
        <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text }}>Review before importing</Text>
        <Text style={{ fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito', marginTop: 4, marginBottom: 24 }}>
          Titles already in your Cinewood library won't be duplicated, we only add what's missing.
        </Text>

        <View style={styles.statRow}>
          <View style={[styles.statCard, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
            <Text style={[styles.statNumber, { color: colors.primary }]}>{ratingsFile?.count ?? 0}</Text>
            <Text style={{ fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito' }}>Ratings found</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
            <Text style={[styles.statNumber, { color: colors.primary }]}>{watchlistFile?.count ?? 0}</Text>
            <Text style={{ fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito' }}>Watchlist items found</Text>
          </View>
        </View>

        <View style={[styles.toggleRow, { borderBottomColor: colors.border }]}>
          <View style={{ flex: 1 }}>
            <Text style={{ ...TYPOGRAPHY.bodyBold, color: ratingsFile ? colors.text : colors.textSecondary }}>
              Import Ratings
            </Text>
            {!ratingsFile && <Text style={{ fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito' }}>No ratings file selected</Text>}
          </View>
          <Switch
            value={importRatingsToggle && !!ratingsFile}
            onValueChange={setImportRatingsToggle}
            disabled={!ratingsFile}
            trackColor={{ false: colors.border, true: colors.primary }}
          />
        </View>

        <View style={[styles.toggleRow, { borderBottomColor: colors.border }]}>
          <View style={{ flex: 1 }}>
            <Text style={{ ...TYPOGRAPHY.bodyBold, color: watchlistFile ? colors.text : colors.textSecondary }}>
              Import Watchlist
            </Text>
            {!watchlistFile && <Text style={{ fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito' }}>No watchlist file selected</Text>}
          </View>
          <Switch
            value={importWatchlistToggle && !!watchlistFile}
            onValueChange={setImportWatchlistToggle}
            disabled={!watchlistFile}
            trackColor={{ false: colors.border, true: colors.primary }}
          />
        </View>

        <TouchableOpacity style={styles.backLink} onPress={() => setStep('select')}>
          <ChevronLeft size={14} color={colors.textSecondary} />
          <Text style={{ fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito' }}>Change files</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.primaryBtn,
            { marginTop: 24, backgroundColor: canImport ? colors.primary : colors.surface },
          ]}
          activeOpacity={0.85}
          disabled={!canImport}
          onPress={startImport}
        >
          <Text style={[styles.primaryBtnText, !canImport && { color: colors.textSecondary }]}>
            Import
          </Text>
        </TouchableOpacity>
      </ScrollView>
    );
  }

  // ─── Step: importing ───────────────────────────────────────────────────────
  if (step === 'importing') {
    const pct = progress.total > 0 ? Math.round((progress.processed / progress.total) * 100) : 0;
    return (
      <View style={[styles.container, styles.centeredFull, { backgroundColor: colors.bg }]}>
        <Animated.View style={{ opacity: importingOpacity, alignItems: 'center', width: '100%' }}>
          <LottieView
            source={DEEP_SEARCH_ANIMATION}
            autoPlay
            loop
            resizeMode="contain"
            style={{ width: 120, height: 79 }}
          />

          <Animated.Text
            style={{
              ...TYPOGRAPHY.headingSmall, color: colors.text,
              textAlign: 'center', opacity: messageFade, marginTop: 20,
            }}
          >
            {STATUS_MESSAGES[statusIndex]}
          </Animated.Text>

          <View style={[styles.progressTrack, { backgroundColor: colors.surface }]}>
            <Animated.View
              style={[
                styles.progressFill,
                { backgroundColor: colors.primary },
                {
                  width: progressAnim.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
                },
              ]}
            />
          </View>
          <Text style={{ fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito', marginTop: 8 }}>
            {progress.total > 0 ? `${progress.processed} / ${progress.total} titles · ${pct}%` : 'Getting started...'}
          </Text>

          <TouchableOpacity style={styles.cancelBtn} onPress={handleCancelPress}>
            <Text style={{ fontSize: 13, color: colors.lost, fontFamily: 'Nunito-Bold' }}>Cancel import</Text>
          </TouchableOpacity>
        </Animated.View>
      </View>
    );
  }

  // ─── Step: done ────────────────────────────────────────────────────────────
  const s = summary || {};
  return (
    <ScrollView style={[styles.container, { backgroundColor: colors.bg }]} contentContainerStyle={{ padding: 24, paddingBottom: 32, flexGrow: 1 }}>
      <View style={styles.successIconWrap}>
        {!s.cancelled && !s.budgetExceeded ? (
          <Buttercup size={80} pose="excited" />
        ) : (
          <CheckCircle2 size={48} color={colors.success} />
        )}
      </View>
      <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text, textAlign: 'center', marginTop: 16 }}>
        {s.budgetExceeded ? 'Import paused' : s.cancelled ? 'Import cancelled' : 'Import complete'}
      </Text>
      {s.budgetExceeded && (
        <Text style={{ fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito', textAlign: 'center', marginTop: 4, paddingHorizontal: 16 }}>
          This import is too large to run right now without risking the app's shared daily Firestore quota.
          Try again tomorrow, or import in smaller batches.
        </Text>
      )}
      {s.cancelled && !s.budgetExceeded && (
        <Text style={{ fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito', textAlign: 'center', marginTop: 4 }}>
          Here's what made it in before you cancelled.
        </Text>
      )}

      {!s.cancelled && !s.budgetExceeded && ((s.ratingsImported || 0) > 0 || (s.watchlistImported || 0) > 0) && (
        <Text style={{ fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito', textAlign: 'center', marginTop: 4, paddingHorizontal: 12 }}>
          Feel free to keep using the app, we'll let you know when your badges are ready.
        </Text>
      )}

      <View style={[styles.summaryCard, { backgroundColor: colors.surface, borderColor: colors.surface, marginTop: 24 }]}>
        <SummaryRow label="Ratings imported" value={s.ratingsImported ?? 0} color={colors.success} colors={colors} />
        <SummaryRow label="Ratings skipped (already rated)" value={s.ratingsSkipped ?? 0} colors={colors} />
        <SummaryRow label="Watchlist imported" value={s.watchlistImported ?? 0} color={colors.success} colors={colors} />
        <SummaryRow label="Watchlist skipped (already saved)" value={s.watchlistSkipped ?? 0} colors={colors} />
        <SummaryRow label="Movies not matched" value={s.notMatched ?? 0} color={s.notMatched ? colors.lost : undefined} last colors={colors} />
      </View>

      {s.unmatchedTitles?.length > 0 && (
        <View style={[styles.unmatchedBox, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
          <Text style={{ fontSize: 13, color: colors.text, fontFamily: 'Nunito-Bold', marginBottom: 4 }}>
            Couldn't find a match for:
          </Text>
          {s.unmatchedTitles.slice(0, 8).map((t, i) => (
            <Text key={`${t}-${i}`} style={{ fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito' }} numberOfLines={1}>• {t}</Text>
          ))}
          {s.unmatchedTitles.length > 8 && (
            <Text style={{ fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito' }}>+ {s.unmatchedTitles.length - 8} more</Text>
          )}
        </View>
      )}

      <View style={{ flex: 1 }} />

      <TouchableOpacity
        style={[styles.primaryBtn, { marginTop: 32, backgroundColor: colors.primary }]}
        activeOpacity={0.85}
        onPress={finish}
      >
        <Text style={styles.primaryBtnText}>Done</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

function SummaryRow({ label, value, color, last, colors }) {
  return (
    <View style={[styles.summaryRow, !last && { borderBottomWidth: 1, borderBottomColor: colors.border }]}>
      <Text style={{ fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito' }}>{label}</Text>
      <Text style={{ ...TYPOGRAPHY.bodyBold, color: color || colors.text }}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centeredFull: { alignItems: 'center', justifyContent: 'center', padding: 32 },

  slotCard: {
    borderWidth: 1,
    borderRadius: 16, padding: 16,
  },
  slotHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  slotIconWrap: {
    width: 30, height: 30, borderRadius: 10,
    alignItems: 'center', justifyContent: 'center', borderWidth: 1,
  },
  pickButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4,
    borderWidth: 1, borderStyle: 'dashed',
    borderRadius: 10, paddingVertical: 8,
  },
  filePickedRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    borderRadius: 10, padding: 8,
  },
  errorBox: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 4, marginTop: 8,
    borderWidth: 1,
    borderRadius: 10, padding: 8,
  },

  primaryBtn: {
    height: 52, borderRadius: 999, alignItems: 'center', justifyContent: 'center',
  },
  primaryBtnText: { color: '#fff', fontSize: 16, fontFamily: 'Nunito-Bold' },

  statRow: { flexDirection: 'row', gap: 16, marginBottom: 24 },
  statCard: {
    flex: 1, borderWidth: 1,
    borderRadius: 16, padding: 16, alignItems: 'center',
  },
  statNumber: { ...TYPOGRAPHY.headingXL },

  toggleRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: 16, borderBottomWidth: 1,
  },
  backLink: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: 16, alignSelf: 'flex-start' },

  progressTrack: {
    width: '100%', height: 8, borderRadius: 999,
    marginTop: 32, overflow: 'hidden',
  },
  progressFill: { height: '100%', borderRadius: 999 },
  cancelBtn: { marginTop: 32, padding: 8 },

  successIconWrap: { alignItems: 'center', marginTop: 16 },
  summaryCard: {
    borderWidth: 1,
    borderRadius: 16, paddingHorizontal: 16,
  },
  summaryRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8,
  },
  unmatchedBox: {
    marginTop: 16, borderRadius: 16,
    padding: 16, borderWidth: 1,
  },
});
