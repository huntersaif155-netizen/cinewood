import React from 'react';
import { KeyboardAvoidingView, StyleSheet } from 'react-native';
import { useHeaderHeight } from '@react-navigation/elements';

// Wrap any screen's content in this instead of a plain <View>.
// It automatically figures out the real header height (instead of a
// hardcoded guess) so the keyboard never covers whatever text box is
// focused, on screens that do or don't have a nav header.
//
// Uses 'padding' behavior on both platforms. Android's 'height' behavior
// resizes the container instead of padding it, which was leaving the input
// bar visually static in some places (it needs android.softwareKeyboardLayoutMode
// set to "resize" in app.json to work at all — see app.json). 'padding' is
// more consistent across both platforms and doesn't depend on that setting.
export default function KeyboardScreen({ children, style, extraOffset = 0 }) {
  let headerHeight = 0;
  try {
    // Throws if this screen isn't rendered inside a navigator header context
    headerHeight = useHeaderHeight();
  } catch (e) {
    headerHeight = 0;
  }

  return (
    <KeyboardAvoidingView
      style={[styles.flex, style]}
      behavior="padding"
      keyboardVerticalOffset={headerHeight + extraOffset}
    >
      {children}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
});
