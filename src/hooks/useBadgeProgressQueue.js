import { useCallback, useRef, useState } from 'react';

// Manages a sequential queue of badge-progress toasts: if one activity
// bumps several badges at once (e.g. rating something adds to both
// "Watchlist Hoarder" and "Movie Buff"), each shows for `durationMs` one
// after another instead of overlapping or only showing one. Dedupes on
// badge id + progress label so the same unchanged state never gets shown
// twice, and is robust to several activities firing in quick succession —
// everything just lands in the queue and drains in order.
export default function useBadgeProgressQueue(durationMs = 2000) {
  const [current, setCurrent] = useState(null);
  const queueRef = useRef([]);
  const showingRef = useRef(false);
  const shownRef = useRef(new Set());

  const playNext = useCallback(() => {
    const next = queueRef.current.shift();
    if (!next) {
      showingRef.current = false;
      setCurrent(null);
      return;
    }
    showingRef.current = true;
    setCurrent(next);
  }, []);

  const enqueue = useCallback((badges) => {
    if (!badges || badges.length === 0) return;
    const fresh = badges.filter((b) => {
      const key = `${b.id}:${b.progressLabel}`;
      if (shownRef.current.has(key)) return false;
      shownRef.current.add(key);
      return true;
    });
    if (fresh.length === 0) return;
    queueRef.current.push(...fresh);
    if (!showingRef.current) playNext();
  }, [playNext]);

  const dismissCurrent = useCallback(() => {
    playNext();
  }, [playNext]);

  return { current, enqueue, dismissCurrent, durationMs };
}
