import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Image } from 'expo-image';
import { ChevronLeft, ChevronRight, Globe, EyeOff, Users, Lock } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, SPACING, RADIUS } from '../theme/tokens';

// Same 4 levels as before, now laid out like Meta's own audience picker
// (Public / Friends / Specific friends / Only me), a plain settings
// list, one option per row, radio on the right, no extra chrome.
export const VISIBILITY_OPTIONS = [
  { key: 'everyone', label: 'Everyone', hint: 'Anyone can see this rating', Icon: Globe },
  { key: 'exceptList', label: 'Everyone except', hint: 'Everyone except people you choose', Icon: EyeOff },
  { key: 'onlyList', label: 'No one except', hint: 'Only people you choose', Icon: Users },
  { key: 'none', label: 'No one', hint: "Only you, won't count toward your watch hours, titles, or badges", Icon: Lock },
];

function OptionRow({ opt, selected, onPress, colors }) {
  const Icon = opt.Icon;
  return (
    <TouchableOpacity
      activeOpacity={0.7}
      onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: SPACING.sm }}
    >
      <View
        style={{
          width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center',
          backgroundColor: selected ? colors.primary : `${colors.textSecondary}1F`,
        }}
      >
        <Icon size={16} color={selected ? '#fff' : colors.textSecondary} />
      </View>
      <View style={{ flex: 1, marginLeft: SPACING.sm }}>
        <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.text }}>{opt.label}</Text>
        <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 1 }}>{opt.hint}</Text>
      </View>
      <View
        style={{
          width: 22, height: 22, borderRadius: 11, borderWidth: 2,
          borderColor: selected ? colors.primary : colors.border,
          alignItems: 'center', justifyContent: 'center', marginLeft: SPACING.sm,
        }}
      >
        {selected && <View style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: colors.primary }} />}
      </View>
    </TouchableOpacity>
  );
}

// Stacked little avatar preview for the "N selected" sub-row, same idea
// as a group chat's member preview.
function AvatarStack({ people, colors }) {
  return (
    <View style={{ flexDirection: 'row' }}>
      {people.slice(0, 3).map((p, i) => (
        <View
          key={p.id}
          style={{
            width: 22, height: 22, borderRadius: 11, marginLeft: i === 0 ? 0 : -8,
            borderWidth: 2, borderColor: colors.surface, overflow: 'hidden', backgroundColor: colors.primary,
            alignItems: 'center', justifyContent: 'center',
          }}
        >
          {p.photoURL ? (
            <Image source={{ uri: p.photoURL }} style={{ width: '100%', height: '100%' }} />
          ) : (
            <Text style={{ color: '#fff', fontSize: 10, fontFamily: 'Nunito-Bold' }}>
              {(p.name || '?')[0]?.toUpperCase()}
            </Text>
          )}
        </View>
      ))}
    </View>
  );
}

export default function RatingPrivacyScreen({
  visibility, onChangeVisibility, selectedPeople, onOpenContacts, onBack,
}) {
  const colors = useThemeColors();
  const needsList = visibility === 'exceptList' || visibility === 'onlyList';

  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: SPACING.md }}>
        <TouchableOpacity
          onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onBack(); }}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          style={{ padding: 2 }}
        >
          <ChevronLeft size={22} color={colors.text} />
        </TouchableOpacity>
        <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.text, flex: 1, textAlign: 'center', marginRight: 22 }}>
          Privacy
        </Text>
      </View>

      <Text style={{ ...TYPOGRAPHY.overline, color: colors.textSecondary, marginBottom: 4 }}>
        WHO CAN SEE THIS RATING
      </Text>

      {VISIBILITY_OPTIONS.map((opt) => (
        <OptionRow
          key={opt.key}
          opt={opt}
          colors={colors}
          selected={visibility === opt.key}
          onPress={() => {
            Haptics.selectionAsync();
            onChangeVisibility(opt.key);
          }}
        />
      ))}

      {needsList && (
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() => { Haptics.selectionAsync(); onOpenContacts(); }}
          style={{
            flexDirection: 'row', alignItems: 'center', marginTop: SPACING.xs,
            padding: SPACING.sm, borderRadius: RADIUS.sm, backgroundColor: colors.bg,
            borderWidth: 1, borderColor: colors.border,
          }}
        >
          {selectedPeople.length > 0 ? (
            <AvatarStack people={selectedPeople} colors={colors} />
          ) : (
            <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: colors.border, borderStyle: 'dashed' }} />
          )}
          <Text style={{ ...TYPOGRAPHY.bodySmallBold, color: colors.text, flex: 1, marginLeft: SPACING.sm }}>
            {selectedPeople.length > 0 ? `${selectedPeople.length} selected` : 'Select people'}
          </Text>
          <ChevronRight size={18} color={colors.textSecondary} />
        </TouchableOpacity>
      )}
    </View>
  );
}
