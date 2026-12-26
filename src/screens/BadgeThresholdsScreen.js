import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView,
  Alert, ActivityIndicator, KeyboardAvoidingView, Platform,
} from 'react-native';
import { RotateCcw, Save, ShieldCheck } from 'lucide-react-native';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { getEditableBadges, DEFAULT_BADGE_THRESHOLDS } from '../data/badges';
import { fetchSavedBadgeOverrides, saveBadgeThreshold, resetBadgeThreshold } from '../services/badgeConfig';

// Turns whatever's currently on each live badge (already reflects any
// override applied at app startup, see applyLatestBadgeThresholds) into
// the local editable strings this screen works with.
function buildInitialValues(badges) {
  const values = {};
  for (const b of badges) {
    values[b.id] = b.progressive
      ? b.levels.map((l) => String(l.target))
      : String(b.target);
  }
  return values;
}

export default function BadgeThresholdsScreen() {
  const colors = useThemeColors();
  const [loading, setLoading] = useState(true);
  const [badges, setBadges] = useState([]);
  const [values, setValues] = useState({});
  const [overriddenIds, setOverriddenIds] = useState(new Set());
  const [savingId, setSavingId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    const editable = getEditableBadges();
    setBadges(editable);
    setValues(buildInitialValues(editable));
    const saved = await fetchSavedBadgeOverrides();
    setOverriddenIds(new Set(Object.keys(saved)));
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const setSimpleValue = (id, text) => {
    setValues((v) => ({ ...v, [id]: text.replace(/[^0-9]/g, '') }));
  };

  const setLevelValue = (id, levelIndex, text) => {
    setValues((v) => {
      const next = [...v[id]];
      next[levelIndex] = text.replace(/[^0-9]/g, '');
      return { ...v, [id]: next };
    });
  };

  // Progressive levels are read in order and the first unmet target stops
  // the walk (see evaluateProgressive in data/badges.js), so unlike a
  // simple badge's single number, these have to stay strictly increasing
  // or later levels would become unreachable (or a lower level would
  // silently absorb a higher one).
  const validate = (badge) => {
    if (badge.progressive) {
      const nums = values[badge.id].map(Number);
      if (nums.some((n) => !Number.isFinite(n) || n <= 0)) return 'Every level needs a whole number greater than 0.';
      for (let i = 1; i < nums.length; i++) {
        if (nums[i] <= nums[i - 1]) return 'Each level must require more than the level before it.';
      }
      return null;
    }
    const n = Number(values[badge.id]);
    if (!Number.isFinite(n) || n <= 0) return 'Needs a whole number greater than 0.';
    return null;
  };

  const handleSave = async (badge) => {
    const error = validate(badge);
    if (error) {
      Alert.alert('Can\u2019t save that', error);
      return;
    }
    setSavingId(badge.id);
    try {
      const value = badge.progressive ? values[badge.id].map(Number) : Number(values[badge.id]);
      await saveBadgeThreshold(badge.id, value);
      setOverriddenIds((s) => new Set(s).add(badge.id));
      Alert.alert(
        'Saved',
        `${badge.name}\u2019s requirement is updated. Each user\u2019s badge is checked against the new number the next time they open Profile or rate something \u2014 already-earned badges will lock again if they no longer qualify, and vice versa.`
      );
    } catch (e) {
      Alert.alert('Error', 'Could not save. Check your connection and try again.');
    } finally {
      setSavingId(null);
    }
  };

  const handleReset = async (badge) => {
    setSavingId(badge.id);
    try {
      await resetBadgeThreshold(badge.id);
      setValues((v) => ({
        ...v,
        [badge.id]: badge.progressive
          ? DEFAULT_BADGE_THRESHOLDS[badge.id].map(String)
          : String(DEFAULT_BADGE_THRESHOLDS[badge.id]),
      }));
      setOverriddenIds((s) => {
        const next = new Set(s);
        next.delete(badge.id);
        return next;
      });
    } catch (e) {
      Alert.alert('Error', 'Could not reset. Check your connection and try again.');
    } finally {
      setSavingId(null);
    }
  };

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.bg }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={[styles.container, { backgroundColor: colors.bg }]} contentContainerStyle={{ padding: 20, paddingBottom: 60 }}>
        <View style={[styles.infoBox, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
          <ShieldCheck size={16} color={colors.primary} />
          <Text style={{ flex: 1, ...TYPOGRAPHY.caption, color: colors.textSecondary, lineHeight: 17 }}>
            Changing a number here doesn't touch anyone's ratings or stats \u2014 it only changes what a badge requires.
            The next time a user opens their profile or rates something, their badges are re-checked against the new
            number: raise it and someone who already had the badge loses it until they catch up; lower it and they get
            it immediately. Living Archive isn't listed here on purpose \u2014 its 500 is a protected requirement.
          </Text>
        </View>

        {badges.map((badge) => (
          <BadgeRow
            key={badge.id}
            badge={badge}
            value={values[badge.id]}
            isOverridden={overriddenIds.has(badge.id)}
            saving={savingId === badge.id}
            colors={colors}
            onChangeSimple={(text) => setSimpleValue(badge.id, text)}
            onChangeLevel={(i, text) => setLevelValue(badge.id, i, text)}
            onSave={() => handleSave(badge)}
            onReset={() => handleReset(badge)}
          />
        ))}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function BadgeRow({ badge, value, isOverridden, saving, colors, onChangeSimple, onChangeLevel, onSave, onReset }) {
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
      <View style={styles.cardHeader}>
        <View style={{ flex: 1 }}>
          <Text style={{ ...TYPOGRAPHY.titleSmall, color: colors.text }}>{badge.name}</Text>
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 2 }} numberOfLines={2}>
            {badge.description}
          </Text>
        </View>
        {isOverridden && (
          <View style={[styles.customPill, { backgroundColor: `${colors.primary}1F`, borderColor: colors.primary }]}>
            <Text style={{ ...TYPOGRAPHY.tiny, color: colors.primary }}>CUSTOM</Text>
          </View>
        )}
      </View>

      {badge.progressive ? (
        <View style={{ marginTop: 12, gap: 8 }}>
          {badge.levels.map((lvl, i) => (
            <View key={lvl.level} style={styles.levelRow}>
              <Text style={{ width: 90, ...TYPOGRAPHY.captionBold, color: colors.textSecondary }} numberOfLines={1}>
                {lvl.label}
              </Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.bg, borderColor: colors.separator, color: colors.text }]}
                value={value[i]}
                onChangeText={(t) => onChangeLevel(i, t)}
                keyboardType="number-pad"
                maxLength={6}
              />
            </View>
          ))}
        </View>
      ) : (
        <View style={{ marginTop: 12 }}>
          <TextInput
            style={[styles.input, { backgroundColor: colors.bg, borderColor: colors.separator, color: colors.text }]}
            value={value}
            onChangeText={onChangeSimple}
            keyboardType="number-pad"
            maxLength={6}
          />
        </View>
      )}

      <View style={styles.actionsRow}>
        {isOverridden && (
          <TouchableOpacity
            style={[styles.resetBtn, { borderColor: colors.border }]}
            activeOpacity={0.8}
            onPress={onReset}
            disabled={saving}
          >
            <RotateCcw size={14} color={colors.textSecondary} />
            <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.textSecondary }}>Reset to default</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          style={[styles.saveBtn, { backgroundColor: colors.primary }, saving && { opacity: 0.6 }]}
          activeOpacity={0.85}
          onPress={onSave}
          disabled={saving}
        >
          {saving ? <ActivityIndicator color="#fff" size="small" /> : <Save size={14} color="#fff" />}
          <Text style={{ ...TYPOGRAPHY.captionBold, color: '#fff' }}>Save</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  infoBox: {
    flexDirection: 'row', gap: 10, alignItems: 'flex-start',
    borderRadius: 16, borderWidth: 1, padding: 14, marginBottom: 16,
  },
  card: { borderRadius: 16, borderWidth: 1, padding: 14, marginBottom: 12 },
  cardHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  customPill: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 3 },
  levelRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  input: {
    flex: 1, borderRadius: 12, borderWidth: 1,
    paddingHorizontal: 12, paddingVertical: 9, ...TYPOGRAPHY.bodySmall,
  },
  actionsRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 12 },
  resetBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9,
  },
  saveBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    borderRadius: 12, paddingHorizontal: 14, paddingVertical: 9,
  },
});
