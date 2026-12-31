import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import * as Device from 'expo-device';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Lite mode drops decorative effects. It turns itself on for phones with
// about 4 GB of memory or less (or Android 9 and older), and the switch in
// Color mode settings overrides that either way.
const KEY = 'liteMode';
const weak = (!!Device.totalMemory && Device.totalMemory < 4.5 * 1024 ** 3)
  || (Platform.OS === 'android' && Platform.Version < 29);

let value = weak;
const listeners = new Set();
const publish = (next) => {
  value = next;
  listeners.forEach((l) => l());
};

AsyncStorage.getItem(KEY).then((v) => { if (v !== null) publish(v === '1'); }).catch(() => {});

export const useLiteMode = () => useSyncExternalStore(
  (l) => { listeners.add(l); return () => listeners.delete(l); },
  () => value,
);

export function setLiteMode(on) {
  publish(on);
  AsyncStorage.setItem(KEY, on ? '1' : '0').catch(() => {});
}
