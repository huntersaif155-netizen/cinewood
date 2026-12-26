import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { X, Ban, Sparkles, Flame, Snowflake, Info } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { shadow, TYPOGRAPHY, SPACING, RADIUS } from '../theme/tokens';
import { auth } from '../services/firebase';
import { getUserRatings, getAllContent, getWatchlist } from '../services/db';
import { buildTasteProfile } from '../services/tasteProfile';
import {
  ALL_GENRES, getCinetuneSettings, updateCinetuneSettings, rankedAffinities,
} from '../services/cinetune';

const DIMENSIONS = [
  { key: 'genre', label: 'Genres', icon: Sparkles },
  { key: 'tag', label: 'Themes & tags', icon: Flame },
  { key: 'director', label: 'Directors', icon: Snowflake },
];

function AffinityBar({ label, score, muted, boosted, onMute, onBoost, colors }) {
  const pct = Math.max(6, Math.round(score * 100));
  return (
    <View style={{ marginBottom: SPACING.md }}>
      <View className="flex-row items-center justify-between" style={{ marginBottom: 6 }}>
        <Text
          style={{ ...TYPOGRAPHY.bodySmall, color: muted ? colors.textSecondary : colors.text, flex: 1, opacity: muted ? 0.5 : 1 }}
          numberOfLines={1}
        >
          {label}
        </Text>
        <View className="flex-row items-center" style={{ gap: 6 }}>
          <TouchableOpacity
            onPress={onBoost}
            style={{
              paddingHorizontal: 8, paddingVertical: 3, borderRadius: RADIUS.pill,
              backgroundColor: boosted ? colors.primary : 'transparent',
              borderWidth: 1, borderColor: boosted ? colors.primary : colors.border,
            }}
          >
            <Text style={{ ...TYPOGRAPHY.captionBold, fontSize: 11, color: boosted ? '#fff' : colors.textSecondary }}>Boost</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={onMute}
            style={{
              paddingHorizontal: 8, paddingVertical: 3, borderRadius: RADIUS.pill,
              backgroundColor: muted ? colors.lost : 'transparent',
              borderWidth: 1, borderColor: muted ? colors.lost : colors.border,
            }}
          >
            <Text style={{ ...TYPOGRAPHY.captionBold, fontSize: 11, color: muted ? '#fff' : colors.textSecondary }}>
              {muted ? 'Muted' : 'Not this'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' }}>
        {!muted && (
          <LinearGradient
            colors={[colors.primary, colors.secondary]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={{ width: `${pct}%`, height: '100%', borderRadius: 3 }}
          />
        )}
      </View>
    </View>
  );
}

export default function CinetuneScreen({ navigation }) {
  const colors = useThemeColors();
  const uid = auth.currentUser?.uid;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [blockedGenreIds, setBlockedGenreIds] = useState([]);
  const [mutedAffinities, setMutedAffinities] = useState({ genre: [], tag: [], director: [] });
  const [boostedAffinities, setBoostedAffinities] = useState({ genre: [], tag: [], director: [] });
  const [profile, setProfile] = useState(null);
  const [activeDim, setActiveDim] = useState('genre');

  useEffect(() => {
    if (!uid) return;
    (async () => {
      try {
        const [settings, allContent] = await Promise.all([getCinetuneSettings(uid), getAllContent()]);
        setBlockedGenreIds(settings.blockedGenreIds);
        setMutedAffinities(settings.mutedAffinities);
        setBoostedAffinities(settings.boostedAffinities);

        const [userRatings, watchlist] = await Promise.all([
          getUserRatings(uid, { allContent }),
          getWatchlist(uid),
        ]);
        const allContentById = new Map(allContent.map((c) => [c.id, c]));
        const watchlistWithContent = watchlist
          .map((w) => ({ content: allContentById.get(w.contentId) }))
          .filter((w) => w.content);
        setProfile(buildTasteProfile(userRatings, watchlistWithContent));
      } catch {
        // best-effort — screen still works for blocking even if the
        // taste-profile read fails (e.g. offline)
      } finally {
        setLoading(false);
      }
    })();
  }, [uid]);

  const persist = (patch) => {
    setSaving(true);
    updateCinetuneSettings(uid, patch).catch(() => {}).finally(() => setSaving(false));
  };

  const toggleBlockedGenre = (genreId) => {
    Haptics.selectionAsync();
    setBlockedGenreIds((prev) => {
      const next = prev.includes(genreId) ? prev.filter((id) => id !== genreId) : [...prev, genreId];
      persist({ blockedGenreIds: next, mutedAffinities, boostedAffinities });
      return next;
    });
  };

  const toggleOverride = (dim, key, kind) => {
    Haptics.selectionAsync();
    // kind is 'mute' or 'boost' — toggling one always clears the other for
    // that key, since "not this" and "boost" are mutually exclusive
    // opinions about the same signal.
    const otherKind = kind === 'mute' ? 'boosted' : 'muted';
    const thisSetter = kind === 'mute' ? setMutedAffinities : setBoostedAffinities;
    const otherSetter = kind === 'mute' ? setBoostedAffinities : setMutedAffinities;
    const thisState = kind === 'mute' ? mutedAffinities : boostedAffinities;
    const otherState = kind === 'mute' ? boostedAffinities : mutedAffinities;

    const currentList = thisState[dim] || [];
    const nextList = currentList.includes(key) ? currentList.filter((k) => k !== key) : [...currentList, key];
    const nextThis = { ...thisState, [dim]: nextList };
    const nextOther = { ...otherState, [dim]: (otherState[dim] || []).filter((k) => k !== key) };

    thisSetter(nextThis);
    otherSetter(nextOther);

    const nextMuted = kind === 'mute' ? nextThis : nextOther;
    const nextBoosted = kind === 'mute' ? nextOther : nextThis;
    persist({ blockedGenreIds, mutedAffinities: nextMuted, boostedAffinities: nextBoosted });
  };

  const overrides = { mutedAffinities, boostedAffinities };
  const ranked = useMemo(() => rankedAffinities(profile, activeDim, overrides, 15), [profile, activeDim, mutedAffinities, boostedAffinities]);

  const ActiveIcon = DIMENSIONS.find((d) => d.key === activeDim)?.icon || Sparkles;

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <View className="flex-row items-center justify-between px-4" style={{ paddingVertical: SPACING.sm }}>
        <View className="flex-row items-center" style={{ gap: 8 }}>
          <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text }}>Cinetune</Text>
          {saving && <ActivityIndicator size="small" color={colors.primary} />}
        </View>
        <TouchableOpacity onPress={() => navigation.goBack()} style={{ padding: 6 }}>
          <X size={22} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>

      {loading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: SPACING.base, paddingBottom: SPACING.xxl }}>
          {/* ── Blocked genres ─────────────────────────────────────── */}
          <View
            style={[
              { backgroundColor: colors.surface, borderRadius: RADIUS.card, padding: SPACING.base, borderWidth: 1, borderColor: colors.border },
              shadow(colors, 'card'),
            ]}
          >
            <View className="flex-row items-center" style={{ gap: 8, marginBottom: 4 }}>
              <Ban size={18} color={colors.lost} />
              <Text style={{ ...TYPOGRAPHY.title, color: colors.text }}>Blocked genres</Text>
            </View>
            <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginBottom: SPACING.md }}>
              Blocked genres are hidden from Search, Explore, and Cfinder. You'll still see them if a friend shares one with you in chat.
            </Text>
            <View className="flex-row flex-wrap" style={{ gap: 8 }}>
              {ALL_GENRES.map((g) => {
                const active = blockedGenreIds.includes(g.id);
                return (
                  <TouchableOpacity
                    key={g.id}
                    onPress={() => toggleBlockedGenre(g.id)}
                    className="rounded-full border"
                    style={{
                      paddingVertical: 7, paddingHorizontal: SPACING.md,
                      backgroundColor: active ? colors.lost : colors.bg,
                      borderColor: active ? colors.lost : colors.border,
                    }}
                  >
                    <Text style={{ ...TYPOGRAPHY.captionBold, color: active ? '#fff' : colors.text }}>{g.name}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* ── Learned taste profile ──────────────────────────────── */}
          <View style={{ marginTop: SPACING.lg }}>
            <View className="flex-row items-center" style={{ gap: 8, marginBottom: 4 }}>
              <ActiveIcon size={18} color={colors.primary} />
              <Text style={{ ...TYPOGRAPHY.title, color: colors.text }}>What Cinetune has learned</Text>
            </View>
            <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginBottom: SPACING.md }}>
              Built from your ratings and watchlist. Mute anything that's off, or boost what you want to see more of.
            </Text>

            <View className="flex-row" style={{ gap: 8, marginBottom: SPACING.base }}>
              {DIMENSIONS.map((d) => {
                const active = activeDim === d.key;
                return (
                  <TouchableOpacity
                    key={d.key}
                    onPress={() => { Haptics.selectionAsync(); setActiveDim(d.key); }}
                    className="rounded-full border"
                    style={{
                      paddingVertical: 7, paddingHorizontal: SPACING.md,
                      backgroundColor: active ? colors.primary : colors.surface,
                      borderColor: active ? colors.primary : colors.border,
                    }}
                  >
                    <Text style={{ ...TYPOGRAPHY.captionBold, color: active ? '#fff' : colors.textSecondary }}>{d.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View
              style={[
                { backgroundColor: colors.surface, borderRadius: RADIUS.card, padding: SPACING.base, borderWidth: 1, borderColor: colors.border },
                shadow(colors, 'card'),
              ]}
            >
              {ranked.length === 0 ? (
                <View className="items-center" style={{ paddingVertical: SPACING.lg }}>
                  <Info size={20} color={colors.textSecondary} />
                  <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.textSecondary, marginTop: 8, textAlign: 'center' }}>
                    Rate a few more titles and Cinetune will start learning your taste here.
                  </Text>
                </View>
              ) : (
                ranked.map((entry) => (
                  <AffinityBar
                    key={entry.key}
                    label={entry.key}
                    score={entry.score}
                    muted={entry.muted}
                    boosted={entry.boosted}
                    onMute={() => toggleOverride(activeDim, entry.key, 'mute')}
                    onBoost={() => toggleOverride(activeDim, entry.key, 'boost')}
                    colors={colors}
                  />
                ))
              )}
            </View>
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
