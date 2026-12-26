import React, { createContext, useContext, useEffect, useState } from 'react';
import { useColorScheme as useSystemColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_PALETTE } from './palette';

const STORAGE_KEY = 'cinewood_theme_mode';
const PALETTE_STORAGE_KEY = 'cinewood_theme_palette';

const ThemeContext = createContext({
  mode: 'system',   // 'system' | 'light' | 'dark' — what the user picked
  scheme: 'dark',   // 'light' | 'dark' — the actually-resolved scheme to render
  setMode: () => {},
  paletteId: DEFAULT_PALETTE, // which named theme pack (Goth, Aesthetic, …) is active
  setPalette: () => {},
  loaded: false,
});

export function ThemeProvider({ children }) {
  const systemScheme = useSystemColorScheme();
  const [mode, setModeState] = useState('system');
  const [paletteId, setPaletteIdState] = useState(DEFAULT_PALETTE);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    Promise.all([
      AsyncStorage.getItem(STORAGE_KEY),
      AsyncStorage.getItem(PALETTE_STORAGE_KEY),
    ])
      .then(([savedMode, savedPalette]) => {
        if (savedMode === 'light' || savedMode === 'dark' || savedMode === 'system') setModeState(savedMode);
        if (savedPalette) setPaletteIdState(savedPalette);
      })
      .finally(() => setLoaded(true));
  }, []);

  const setMode = (next) => {
    setModeState(next);
    AsyncStorage.setItem(STORAGE_KEY, next).catch(() => {});
  };

  const setPalette = (next) => {
    setPaletteIdState(next);
    AsyncStorage.setItem(PALETTE_STORAGE_KEY, next).catch(() => {});
  };

  const scheme = mode === 'system' ? (systemScheme === 'dark' ? 'dark' : 'light') : mode;

  return (
    <ThemeContext.Provider value={{ mode, scheme, setMode, paletteId, setPalette, loaded }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
