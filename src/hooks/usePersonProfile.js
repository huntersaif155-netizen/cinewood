import { useEffect, useState } from 'react';
import { getPersonProfile } from '../services/tmdb';
import { getMyRatedTitleKeys, ratedTitleKey } from '../services/db';
import { auth } from '../services/firebase';

// Loads a person's TMDb profile (stats, top titles, bio, filmography grid)
// and, once that is in, how many of their titles the signed-in user has
// rated. Shared by the cast long-press peek and the Actor screen. The TMDb
// side is cached per person in services/tmdb.js, so opening the profile
// straight after the peek does not refetch anything.
export default function usePersonProfile(personId, department = 'Acting', enabled = true) {
  const [state, setState] = useState({ loading: !!personId && enabled, error: false, profile: null, ratedCount: null });

  useEffect(() => {
    if (!personId || !enabled) return undefined;
    let cancelled = false;
    setState({ loading: true, error: false, profile: null, ratedCount: null });

    getPersonProfile(personId, department)
      .then((profile) => {
        if (cancelled) return;
        setState({ loading: false, error: false, profile, ratedCount: null });
        const uid = auth.currentUser?.uid;
        if (!uid) return;
        getMyRatedTitleKeys(uid)
          .then((keys) => {
            if (cancelled) return;
            const ratedCount = profile.refs.reduce(
              (n, r) => n + (keys.has(ratedTitleKey(r.mediaType, r.tmdbId)) || keys.has(`any:${r.tmdbId}`) ? 1 : 0),
              0,
            );
            setState((prev) => ({ ...prev, ratedCount }));
          })
          .catch(() => {}); // the rated count is a bonus, never block the profile on it
      })
      .catch(() => {
        if (!cancelled) setState({ loading: false, error: true, profile: null, ratedCount: null });
      });

    return () => { cancelled = true; };
  }, [personId, department, enabled]);

  return state;
}
