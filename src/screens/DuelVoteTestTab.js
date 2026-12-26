import React, { useState } from 'react';
import { View, Text, TextInput, Pressable, Alert, ScrollView } from 'react-native';
import { Swords } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { castDuelVote } from '../services/duelsApi';

// Dev-only tool: cast several test votes on one duel from a single account,
// to exercise the community/judge tally logic without real test accounts.
// Only works at all if this signed-in email is in the Worker's
// config.devTestVoterEmails allowlist (appConfig/duels doc) — everyone
// else's requests here just fail with a normal 403.
export default function DuelVoteTestTab() {
  const colors = useThemeColors();
  const [duelId, setDuelId] = useState('');
  const [votedFor, setVotedFor] = useState('');
  const [pool, setPool] = useState('community');
  const [slot, setSlot] = useState(1);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState([]);

  const appendLog = (line) => setLog((l) => [line, ...l].slice(0, 20));

  const handleCastTestVote = async () => {
    if (!duelId.trim() || !votedFor.trim()) {
      return Alert.alert('Missing info', 'Enter a Duel ID and the contestant UID to vote for.');
    }
    setBusy(true);
    Haptics.selectionAsync();
    try {
      await castDuelVote(duelId.trim(), votedFor.trim(), null, { testSlot: slot, forcePool: pool });
      appendLog(`✓ slot ${slot} → voted ${votedFor.trim()} (${pool})`);
      setSlot((s) => s + 1);
    } catch (err) {
      appendLog(`✗ slot ${slot}: ${err.message}`);
      Alert.alert("Vote didn't go through", err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: 20, gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
        <Swords size={18} color={colors.primary} />
        <Text style={{ fontFamily: 'Fredoka-SemiBold', fontSize: 16, color: colors.text }}>Test Duel Voting</Text>
      </View>
      <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, lineHeight: 18, marginBottom: 4 }}>
        Casts one test vote per tap from your dev account, under its own test
        slot — so you can simulate many voters without many accounts. Only
        works on accounts allowlisted in appConfig/duels.devTestVoterEmails.
        Use a throwaway duel, not a live one — these land in the real tallies.
      </Text>

      <Field label="Duel ID" colors={colors}>
        <TextInput
          value={duelId}
          onChangeText={setDuelId}
          placeholder="paste duel id"
          placeholderTextColor={colors.textSecondary}
          autoCapitalize="none"
          style={{ borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, color: colors.text, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10 }}
        />
      </Field>

      <Field label="Vote for (contestant UID)" colors={colors}>
        <TextInput
          value={votedFor}
          onChangeText={setVotedFor}
          placeholder="contestant uid"
          placeholderTextColor={colors.textSecondary}
          autoCapitalize="none"
          style={{ borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, color: colors.text, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10 }}
        />
      </Field>

      <Field label="Pool" colors={colors}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {['community', 'official_judge'].map((p) => (
            <Pressable
              key={p}
              onPress={() => setPool(p)}
              style={{ flex: 1, paddingVertical: 10, borderRadius: 14, alignItems: 'center', backgroundColor: pool === p ? colors.primary : colors.surface, borderWidth: 1, borderColor: colors.border }}
            >
              <Text style={{ ...TYPOGRAPHY.bodySmallBold, color: pool === p ? '#fff' : colors.text }}>{p === 'community' ? 'Community' : 'Official Judge'}</Text>
            </Pressable>
          ))}
        </View>
      </Field>

      <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>Next test slot: {slot}</Text>

      <Pressable
        onPress={handleCastTestVote}
        disabled={busy}
        style={{ backgroundColor: colors.primary, borderRadius: 14, paddingVertical: 13, alignItems: 'center', opacity: busy ? 0.6 : 1 }}
      >
        <Text style={{ color: '#fff', ...TYPOGRAPHY.bodySmallBold }}>{busy ? 'Casting…' : `Cast test vote #${slot}`}</Text>
      </Pressable>

      {log.length > 0 && (
        <View style={{ marginTop: 8, gap: 4 }}>
          {log.map((line, i) => (
            <Text key={i} style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>{line}</Text>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

function Field({ label, children, colors }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: 12, fontFamily: 'Nunito-Bold', color: colors.textSecondary }}>{label.toUpperCase()}</Text>
      {children}
    </View>
  );
}
