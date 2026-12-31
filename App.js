// Must be the very first import in the app, before anything else, this is
// what registers the native gesture-handler module that SwipeToReply (and
// react-navigation's own gestures) depend on.
import 'react-native-gesture-handler';
import './global.css';
import { initErrorReporting } from './src/services/errorReporting';
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { enableFreeze } from 'react-native-screens';
import * as Font from 'expo-font';
import { GluestackUIProvider } from '@gluestack-ui/themed';
import { config } from '@gluestack-ui/config';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import RootNavigator from './src/navigation/RootNavigator';
import ErrorBoundary from './src/components/ErrorBoundary';
import OfflineBanner from './src/components/OfflineBanner';
import { ThemeProvider, useTheme } from './src/theme/ThemeContext';
SplashScreen.preventAutoHideAsync().catch(() => {});
// Screens hidden behind the current one stop re-rendering until you return.
enableFreeze(true);
initErrorReporting();


// Everything that needs to know the resolved light/dark scheme lives inside
// ThemeProvider, since useTheme() only works below it in the tree.
function Root() {
  const [fontsLoaded, setFontsLoaded] = useState(false);
  const { scheme, loaded: themeLoaded } = useTheme();

  useEffect(() => {
    Font.loadAsync({
      Fredoka: require('./assets/fonts/Fredoka-Regular.ttf'),
      'Fredoka-SemiBold': require('./assets/fonts/Fredoka-SemiBold.ttf'),
      Nunito: require('./assets/fonts/Nunito-Regular.ttf'),
      'Nunito-Bold': require('./assets/fonts/Nunito-Bold.ttf'),
    })
      .catch(() => {})
      .finally(() => setFontsLoaded(true));
  }, []);

  useEffect(() => {
    if (fontsLoaded && themeLoaded) SplashScreen.hideAsync().catch(() => {});
  }, [fontsLoaded, themeLoaded]);

  return (
    <GluestackUIProvider config={config} colorMode={scheme}>
      <View className={scheme === 'dark' ? 'dark flex-1' : 'flex-1'}>
        <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
        {/* Wrapped here (inside ThemeProvider) rather than around <App>,
            since ErrorBoundary needs useThemeColors() to style its fallback
            screen, and that hook only works below ThemeProvider. */}
        <ErrorBoundary>
          <RootNavigator />
        </ErrorBoundary>
        <OfflineBanner />
      </View>
    </GluestackUIProvider>
  );
}

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <SafeAreaProvider>
          <ThemeProvider>
            <Root />
          </ThemeProvider>
        </SafeAreaProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
