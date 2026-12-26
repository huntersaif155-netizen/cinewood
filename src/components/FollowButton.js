import React from 'react';
import { Text, ActivityIndicator } from 'react-native';
import { UserPlus, UserCheck } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { RADIUS } from '../theme/tokens';
import PressScale from './PressScale';

// Controlled (isFollowing/onToggle passed in) rather than owning its own
// Firestore calls — the four places this shows up (ActorScreen, cast
// cards, search results, FollowedPeopleScreen) all source "is this person
// followed" differently (a single getDoc vs. a Set built from one list
// fetch), so the button itself stays dumb about where that answer came
// from and just renders it.
export default function FollowButton({ isFollowing, onToggle, busy, size = 'md', iconOnly = false, style }) {
  const colors = useThemeColors();
  const compact = size === 'sm';
  const iconSize = compact ? 12 : 15;

  if (iconOnly) {
    return (
      <PressScale
        scaleTo={0.9}
        disabled={busy}
        onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onToggle(); }}
        style={[
          {
            width: 26, height: 26, borderRadius: 13,
            alignItems: 'center', justifyContent: 'center',
            borderWidth: 1,
            borderColor: isFollowing ? colors.border : colors.primary,
            backgroundColor: isFollowing ? colors.surface : colors.primary,
          },
          busy && { opacity: 0.6 },
          style,
        ]}
      >
        {busy ? (
          <ActivityIndicator size="small" color={isFollowing ? colors.textSecondary : '#fff'} />
        ) : isFollowing ? (
          <UserCheck size={13} color={colors.textSecondary} />
        ) : (
          <UserPlus size={13} color="#fff" />
        )}
      </PressScale>
    );
  }

  return (
    <PressScale
      scaleTo={0.95}
      disabled={busy}
      onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onToggle(); }}
      style={[
        {
          flexDirection: 'row', alignItems: 'center', gap: 6,
          paddingVertical: compact ? 6 : 9,
          paddingHorizontal: compact ? 10 : 16,
          borderRadius: RADIUS.pill,
          borderWidth: 1,
          borderColor: isFollowing ? colors.border : colors.primary,
          backgroundColor: isFollowing ? colors.surface : colors.primary,
        },
        busy && { opacity: 0.6 },
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator size="small" color={isFollowing ? colors.textSecondary : '#fff'} />
      ) : (
        <>
          {isFollowing ? (
            <UserCheck size={compact ? 12 : 15} color={colors.textSecondary} />
          ) : (
            <UserPlus size={compact ? 12 : 15} color="#fff" />
          )}
          <Text style={{
            color: isFollowing ? colors.textSecondary : '#fff',
            fontFamily: 'Nunito-Bold',
            fontSize: compact ? 11.5 : 13.5,
          }}>
            {isFollowing ? 'Following' : 'Follow'}
          </Text>
        </>
      )}
    </PressScale>
  );
}
