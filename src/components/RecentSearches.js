import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Clock, X } from 'lucide-react-native';
import { TYPOGRAPHY, SPACING } from '../theme/tokens';

export const RECENT_SEARCHES_KEY = 'cinewood_recent_searches';

export default function RecentSearches({ terms, onSelect, onRemove, onClearAll, colors }) {
  if (!terms.length) return null;
  return (
    <View style={{ paddingHorizontal: 20, paddingTop: SPACING.md }}>
      <View className="flex-row items-center justify-between" style={{ marginBottom: SPACING.xs }}>
        <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.5 }}>
          Recent Searches
        </Text>
        <TouchableOpacity onPress={onClearAll} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.primary }}>Clear</Text>
        </TouchableOpacity>
      </View>
      {terms.map((term) => (
        <TouchableOpacity
          key={term}
          className="flex-row items-center"
          style={{ paddingVertical: 10 }}
          activeOpacity={0.6}
          onPress={() => onSelect(term)}
        >
          <Clock size={15} color={colors.textSecondary} />
          <Text style={{ flex: 1, marginLeft: 10, ...TYPOGRAPHY.bodySmall, color: colors.text }} numberOfLines={1}>
            {term}
          </Text>
          <TouchableOpacity onPress={() => onRemove(term)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} style={{ padding: 2 }}>
            <X size={15} color={colors.textSecondary} />
          </TouchableOpacity>
        </TouchableOpacity>
      ))}
    </View>
  );
}
