import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { X, CornerUpLeft } from 'lucide-react-native';
import { RADIUS, SPACING, TYPOGRAPHY } from '../theme/tokens';

// mode="compose": shown above the composer while a reply is staged, with a
//   cancel (X) button.
// mode="bubble": shown inside a sent message, quoting what it replied to.
//   Tapping it scrolls to and highlights the original (via onPress).
export default function ReplyQuoteStrip({ replyTo, mode = 'bubble', isMine, colors, onPress, onCancel }) {
  if (!replyTo) return null;

  const content = (
    <View
      style={[
        styles.strip,
        mode === 'compose'
          ? { backgroundColor: colors.surface, borderColor: colors.surface, borderLeftColor: colors.primary }
          : {
              borderLeftColor: isMine ? 'rgba(255,255,255,0.6)' : colors.primary,
              backgroundColor: isMine ? 'rgba(255,255,255,0.14)' : `${colors.primary}14`,
              marginBottom: 4,
            },
      ]}
    >
      <View style={{ flex: 1 }}>
        <Text
          numberOfLines={1}
          style={[
            styles.name,
            { color: mode === 'compose' ? colors.primary : (isMine ? 'rgba(255,255,255,0.85)' : colors.primary) },
          ]}
        >
          {replyTo.senderName || 'Someone'}
        </Text>
        <Text
          numberOfLines={1}
          style={[
            styles.preview,
            { color: mode === 'compose' ? colors.textSecondary : (isMine ? 'rgba(255,255,255,0.75)' : colors.textSecondary) },
          ]}
        >
          {replyTo.preview || 'a message'}
        </Text>
      </View>
      {mode === 'compose' ? (
        <TouchableOpacity onPress={onCancel} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <X size={16} color={colors.textSecondary} />
        </TouchableOpacity>
      ) : (
        <CornerUpLeft size={12} color={isMine ? 'rgba(255,255,255,0.6)' : colors.textSecondary} />
      )}
    </View>
  );

  if (mode === 'bubble') {
    return (
      <TouchableOpacity activeOpacity={0.7} onPress={onPress}>
        {content}
      </TouchableOpacity>
    );
  }
  return content;
}

const styles = StyleSheet.create({
  strip: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    borderLeftWidth: 3, borderRadius: RADIUS.sm,
    paddingVertical: 6, paddingHorizontal: SPACING.sm,
  },
  name: { ...TYPOGRAPHY.overline, marginBottom: 1 },
  preview: { ...TYPOGRAPHY.caption },
});
