import { useEffect, useState } from 'react';
import NetInfo from '@react-native-community/netinfo';

// Single source of truth for "is this device online right now" — used by
// OfflineBanner (global) and any screen/action that wants to check before
// firing off a write (e.g. skip an optimistic update if we already know
// we're offline, rather than letting it silently queue/fail).
export default function useOnlineStatus() {
  // Assume online until NetInfo reports otherwise, so we don't flash the
  // banner on a fast, healthy connection while the first check resolves.
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      // isInternetReachable can briefly be `null` while it's still
      // probing — only treat it as offline once we get an explicit false,
      // and always trust isConnected as the first signal.
      setIsOnline(state.isConnected !== false && state.isInternetReachable !== false);
    });
    return unsubscribe;
  }, []);

  return isOnline;
}
