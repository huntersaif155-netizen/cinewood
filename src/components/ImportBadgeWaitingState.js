import React, { useEffect, useState } from 'react';
import { View, Text } from 'react-native';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import Buttercup from './Buttercup';

// Shown instead of the real badge grid while users/{uid}.importJob is
// still pending (see getImportJobStatus/startImportBadgeWindow in
// services/badges.js). The underlying badge data is already correct by
// this point — this is purely about not revealing it yet, so a person who
// just bulk-imported their IMDb history gets to explore the app first
// instead of being hit with a wall of unlock modals the moment they land.
export default function ImportBadgeWaitingState({ readyAt, isSelf }) {
  const colors = useThemeColors();
  const [remainingLabel, setRemainingLabel] = useState(() => formatRemaining(readyAt));

  useEffect(() => {
    const interval = setInterval(() => setRemainingLabel(formatRemaining(readyAt)), 15000);
    return () => clearInterval(interval);
  }, [readyAt]);

  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 }}>
      <Buttercup size={90} pose="sleepy" />
      <Text style={{ fontFamily: 'Fredoka-SemiBold', fontSize: 19, color: colors.text, textAlign: 'center', marginTop: 20 }}>
        {isSelf ? "We're sorting through your import" : 'Still catching up on their import'}
      </Text>
      <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.textSecondary, textAlign: 'center', marginTop: 8, lineHeight: 19, maxWidth: 280 }}>
        {isSelf
          ? "Badges from everything you imported are being counted up. Go explore the app for a bit — we'll have them ready soon."
          : "Their badges from a recent import are still settling. Check back in a bit."}
      </Text>
      {remainingLabel && (
        <View style={{ marginTop: 16, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, paddingVertical: 6, paddingHorizontal: 14 }}>
          <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.textSecondary }}>{remainingLabel}</Text>
        </View>
      )}
    </View>
  );
}

function formatRemaining(readyAt) {
  if (!readyAt) return null;
  const ms = readyAt - Date.now();
  if (ms <= 0) return 'Almost there...';
  const mins = Math.ceil(ms / 60000);
  return mins <= 1 ? 'Ready in about a minute' : `Ready in about ${mins} minutes`;
}
