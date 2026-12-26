import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Download, Film, Tv, Share2, ChevronRight } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';

// Only "importIMDb" is wired up today. The rest are listed so people can see
// what's coming and so adding a new source later is just one more row here.
const ROWS = [
  {
    key: 'importIMDb',
    Icon: Download,
    label: 'Import IMDb Library',
    subtitle: 'Bring over your ratings and watchlist from IMDb',
    screen: 'ImdbImport',
    enabled: true,
  },
  {
    key: 'importLetterboxd',
    Icon: Film,
    label: 'Import Letterboxd',
    subtitle: 'Coming soon',
    enabled: false,
  },
  {
    key: 'importTrakt',
    Icon: Tv,
    label: 'Import Trakt',
    subtitle: 'Coming soon',
    enabled: false,
  },
  {
    key: 'exportCinewood',
    Icon: Share2,
    label: 'Export Cinewood Library',
    subtitle: 'Coming soon',
    enabled: false,
  },
];

export default function ImportExportScreen({ navigation }) {
  const colors = useThemeColors();
  return (
    <View className="flex-1 pt-2" style={{ backgroundColor: colors.bg }}>
      <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.captionBold, letterSpacing: 0.5, paddingHorizontal: 16, paddingBottom: 8, paddingTop: 8 }}>
        MIGRATE YOUR LIBRARY
      </Text>
      {ROWS.map((row) => (
        <TouchableOpacity
          key={row.key}
          className="flex-row items-center gap-2.5 px-4 py-3.5 border-b"
          style={{ borderColor: colors.border, opacity: row.enabled ? 1 : 0.5 }}
          activeOpacity={row.enabled ? 0.7 : 1}
          disabled={!row.enabled}
          onPress={() => {
            Haptics.selectionAsync();
            navigation.navigate(row.screen);
          }}
        >
          <View
            className="w-8 h-8 rounded-xl items-center justify-center border"
            style={{ backgroundColor: colors.bg, borderColor: colors.separator }}
          >
            <row.Icon size={18} color={row.enabled ? colors.primary : colors.textSecondary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.text }}>{row.label}</Text>
            <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>{row.subtitle}</Text>
          </View>
          {row.enabled && <ChevronRight size={18} color={colors.textSecondary} />}
        </TouchableOpacity>
      ))}
    </View>
  );
}
