import React, { memo, useCallback, useEffect, useState } from 'react';
import { StyleSheet, TextInput, TouchableOpacity, View } from 'react-native';
import Animated, { Easing, FadeInUp, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { ArrowUp, Paperclip } from 'lucide-react-native';
import { RADIUS, SPACING, TYPOGRAPHY } from '../theme/tokens';

function ChatComposer({ colors, bottomInset, onSend, onTypingChange, onOpenComposerMenu }) {
  const [text, setText] = useState('');
  const sendButtonScale = useSharedValue(0.85);
  const hasText = !!text.trim();
  const sendButtonStyle = useAnimatedStyle(() => ({
    transform: [{ scale: sendButtonScale.value }],
  }));

  useEffect(() => {
    sendButtonScale.value = withSpring(hasText ? 1 : 0.85, { damping: 14, stiffness: 260 });
  }, [hasText, sendButtonScale]);

  const handleChangeText = useCallback((value) => {
    setText(value);
    onTypingChange(value);
  }, [onTypingChange]);

  const handleSend = useCallback(() => {
    const trimmed = text.trim();
    if (!trimmed) return;
    // Keep typing responsive: clear the local draft before waiting for the
    // Firestore send, while the message itself appears optimistically in the
    // live list.
    setText('');
    onSend(trimmed);
  }, [onSend, text]);

  return (
    <Animated.View
      entering={FadeInUp.duration(180).easing(Easing.out(Easing.cubic))}
      style={[styles.row, { paddingBottom: Math.max(bottomInset, 10) }]}
    >
      <TouchableOpacity
        style={[styles.attachButton, { backgroundColor: colors.bg, borderColor: colors.separator }]}
        onPress={onOpenComposerMenu}
        accessibilityRole="button"
        accessibilityLabel="Open attachments and chat actions"
      >
        <Paperclip size={22} color={colors.primary} />
      </TouchableOpacity>
      <TextInput
        style={[
          styles.input,
          { backgroundColor: colors.bg, color: colors.text, borderColor: colors.border, fontFamily: 'Nunito' },
        ]}
        value={text}
        onChangeText={handleChangeText}
        placeholder="Message"
        placeholderTextColor={colors.textSecondary}
        multiline
        maxLength={2000}
        accessibilityLabel="Message"
      />
      <Animated.View style={sendButtonStyle}>
        <TouchableOpacity
          style={[styles.sendButton, { backgroundColor: hasText ? colors.primary : `${colors.primary}66` }]}
          onPress={handleSend}
          disabled={!hasText}
          accessibilityRole="button"
          accessibilityLabel="Send message"
          accessibilityState={{ disabled: !hasText }}
        >
          <ArrowUp size={20} color="#fff" />
        </TouchableOpacity>
      </Animated.View>
    </Animated.View>
  );
}

export default memo(ChatComposer);

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.base,
    paddingVertical: SPACING.sm,
  },
  attachButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  input: {
    flex: 1,
    borderRadius: RADIUS.lg,
    paddingHorizontal: SPACING.base,
    paddingVertical: 10,
    ...TYPOGRAPHY.body,
    maxHeight: 120,
    borderWidth: 1,
  },
  sendButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
