import { useRef, useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';

// Root cause this exists to fix: an async handler like
//   const onTap = async (item) => {
//     const existing = await lookup(item);
//     navigation.navigate('Detail', { id: existing.id });
//   }
// has no idea, once the await resolves, whether the screen that started it
// is still the one on screen — navigation.navigate() operates on the whole
// nav tree, not "this component", so if the user backed out or switched tabs
// while the await was pending, the stale call still fires and a completely
// different screen suddenly navigates somewhere the current user never asked
// for. Check `isFocused.current` after every await in a handler like this,
// and bail out instead of navigating/setState-ing if it's gone false.
export function useIsScreenFocused() {
  const isFocused = useRef(true);
  useFocusEffect(
    useCallback(() => {
      isFocused.current = true;
      return () => { isFocused.current = false; };
    }, [])
  );
  return isFocused;
}
