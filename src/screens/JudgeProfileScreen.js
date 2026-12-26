import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, Alert } from 'react-native';
import { Image } from 'expo-image';
import { Trophy, Star, Clock, Flag } from 'lucide-react-native';
import Animated, { FadeInDown, FadeIn, ZoomIn, Easing } from 'react-native-reanimated';
import { useThemeColors } from '../theme/palette';
import { SPACING, RADIUS, TYPOGRAPHY, shadow } from '../theme/tokens';
import { getJudgeProfile, reportJudge } from '../services/duelsApi';
import { getUserProfile } from '../services/db';
import { auth } from '../services/firebase';
import { SkeletonBlock } from '../components/Skeleton';
import { StatSkeleton } from '../components/ProfileSkeletons';

const REPORT_REASONS = [
  { value: 'harassment', label: 'Harassment' },
  { value: 'vote_manipulation', label: 'Vote manipulation' },
  { value: 'conflict_of_interest', label: 'Conflict of interest' },
  { value: 'spam', label: 'Spam' },
  { value: 'other', label: 'Other' },
];

export default function JudgeProfileScreen({ route }) {
  const { uid, duelId } = route.params; // duelId optional — present when opened from a specific duel's context
  const colors = useThemeColors();
  const [judge, setJudge] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([getJudgeProfile(uid), getUserProfile(uid).catch(() => null)])
      .then(([j, p]) => { setJudge(j); setProfile(p); })
      .finally(() => setLoading(false));
  }, [uid]);

  const handleReport = () => {
    if (uid === auth.currentUser?.uid) {
      Alert.alert("That's you", "You can't report yourself.");
      return;
    }
    Alert.alert(
      'Report this judge',
      'What\u2019s the issue?',
      [
        ...REPORT_REASONS.map((r) => ({
          text: r.label,
          onPress: async () => {
            try {
              const res = await reportJudge(uid, { duelId: duelId || null, voteId: null, reason: r.value });
              Alert.alert(res.alreadyReported ? 'Already reported' : 'Report sent', res.alreadyReported ? "You've already filed this exact report." : "Thanks — this stays private and goes to review.");
            } catch (err) {
              Alert.alert("Couldn't send the report", err.message);
            }
          },
        })),
        { text: 'Cancel', style: 'cancel' },
      ]
    );
  };

  if (loading) {
    // Same shape as the real layout below, top to bottom — avatar, name,
    // stat row, report button — instead of a bare spinner popping
    // straight to a fully-formed page.
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, padding: SPACING.base }}>
        <View style={{ alignItems: 'center', marginBottom: SPACING.lg }}>
          <SkeletonBlock width={72} height={72} radius={36} style={{ marginBottom: 10 }} />
          <SkeletonBlock width={140} height={18} radius={6} />
        </View>
        <View style={[{ flexDirection: 'row', backgroundColor: colors.surface, borderRadius: RADIUS.card, padding: SPACING.base, marginBottom: SPACING.base }, shadow(colors, 'subtle')]}>
          <StatSkeleton /><StatSkeleton /><StatSkeleton />
        </View>
        <SkeletonBlock width="100%" height={40} radius={RADIUS.pill} />
      </View>
    );
  }

  if (!judge) {
    return (
      <Animated.View entering={FadeIn.duration(200)} style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: SPACING.lg }}>
        <Text style={{ ...TYPOGRAPHY.body, color: colors.textSecondary, textAlign: 'center' }}>
          This person hasn't judged any Duels yet.
        </Text>
      </Animated.View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, padding: SPACING.base }}>
      <Animated.View entering={FadeInDown.duration(280).easing(Easing.out(Easing.cubic))} style={{ alignItems: 'center', marginBottom: SPACING.lg }}>
        {profile?.photoURL ? (
          <Image source={{ uri: profile.photoURL }} style={{ width: 72, height: 72, borderRadius: 36 }} />
        ) : (
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: colors.surface }} />
        )}
        <View className="flex-row items-center" style={{ gap: 6, marginTop: SPACING.sm }}>
          <Text style={{ ...TYPOGRAPHY.heading, color: colors.text }}>{profile?.name || 'Judge'}</Text>
          {judge.isJudgeOfTheArena ? (
            <Animated.View entering={ZoomIn.delay(200).duration(320).easing(Easing.out(Easing.back(1.6)))}>
              <Trophy size={18} color={colors.secondary} />
            </Animated.View>
          ) : null}
        </View>
        {judge.isJudgeOfTheArena ? (
          <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.secondary, marginTop: 2 }}>Judge of the Arena</Text>
        ) : null}
      </Animated.View>

      <Animated.View
        entering={FadeInDown.delay(60).duration(280).easing(Easing.out(Easing.cubic))}
        style={[{ flexDirection: 'row', backgroundColor: colors.surface, borderRadius: RADIUS.card, padding: SPACING.base, marginBottom: SPACING.base }, shadow(colors, 'subtle')]}
      >
        <Stat icon={<Trophy size={16} color={colors.secondary} />} value={judge.verifiedWins || 0} label="Duel wins" colors={colors} />
        <Stat icon={<Star size={16} color={colors.secondary} />} value={judge.titlesRatedCount || 0} label="Titles rated" colors={colors} />
        <Stat icon={<Clock size={16} color={colors.secondary} />} value={Math.round(judge.watchedHoursVerified || 0)} label="Hours watched" colors={colors} />
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(120).duration(280).easing(Easing.out(Easing.cubic))}>
        <TouchableOpacity
          onPress={handleReport}
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: colors.border }}
        >
          <Flag size={14} color={colors.textSecondary} />
          <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.textSecondary }}>Report</Text>
        </TouchableOpacity>
      </Animated.View>
    </View>
  );
}

function Stat({ icon, value, label, colors }) {
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      {icon}
      <Text style={{ ...TYPOGRAPHY.titleSmall, color: colors.text, marginTop: 4 }}>{value}</Text>
      <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }} numberOfLines={1}>{label}</Text>
    </View>
  );
}
