import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import Buttercup from './Buttercup';
import { captureException } from '../services/errorReporting';

// Catches render-time crashes anywhere below it in the tree and shows a
// "something went wrong" screen with a retry button instead of a blank
// white screen / full app crash. Does NOT catch errors in event handlers,
// async code, or effects — those still need their own try/catch (most
// screens already handle their own fetch errors with Alert.alert).
//
// Class components can't call hooks, so colors are resolved by the
// functional wrapper below and passed in as a prop.
class ErrorBoundaryInner extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    captureException(error, { componentStack: info?.componentStack });
  }

  reset = () => {
    this.setState({ error: null });
  };

  render() {
    const { colors } = this.props;
    if (this.state.error) {
      return (
        <View style={[styles.container, { backgroundColor: colors.bg }]}>
          <Buttercup size={72} pose="sleepy" />
          <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text, marginTop: 16, textAlign: 'center' }}>
            Something went wrong
          </Text>
          <Text style={[styles.message, { color: colors.textSecondary }]}>
            Cinewood ran into an unexpected error. You can try again — if it keeps happening,
            let us know from Settings → Feedback.
          </Text>
          <TouchableOpacity style={[styles.retryButton, { backgroundColor: colors.primary }]} onPress={this.reset}>
            <Text style={styles.retryText}>Try Again</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return this.props.children;
  }
}

export default function ErrorBoundary(props) {
  const colors = useThemeColors();
  return <ErrorBoundaryInner {...props} colors={colors} />;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  message: {
    ...TYPOGRAPHY.body,
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 32,
  },
  retryButton: {
    paddingVertical: 16,
    paddingHorizontal: 32,
    borderRadius: 999,
  },
  retryText: {
    color: '#fff',
    ...TYPOGRAPHY.bodyBold,
  },
});
