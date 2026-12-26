import * as Linking from 'expo-linking';

// Cinewood only has a custom scheme (no web/universal-link domain yet), so
// a link only opens something if the recipient already has the app
// installed — that's the standard MVP tradeoff and fine for a friend-group
// app shared via WhatsApp/Instagram Story.
//
// Handles cinewood://title/<contentId> — mirrors the same
// navigationRef.current.navigate('Home', { screen: 'ContentDetail', ... })
// pattern already used by attachNotificationResponseHandler for push
// notification taps, so a shared link and a push tap land in the same
// place the same way.
export function buildContentLink(contentId) {
  return Linking.createURL(`title/${contentId}`);
}

// Shared from ListDetailScreen's Share button.
export function buildListLink(listId) {
  return Linking.createURL(`list/${listId}`);
}

function handleUrl(url, navigationRef) {
  console.log('[deep-linking] handleUrl called', { url });
  if (!url) return;
  // For a custom-scheme URL like cinewood://title/abc123, expo-linking
  // puts the first segment in `hostname` (not `path`) — path is only
  // what comes after that. See expo/expo#16235.
  const { hostname, path } = Linking.parse(url);
  if (!((hostname === 'title' || hostname === 'list') && path)) {
    console.log('[deep-linking] URL ignored', { hostname, path });
    return;
  }

  const doNavigate = () => {
    if (hostname === 'title') {
      navigationRef.current.navigate('Home', { screen: 'ContentDetail', params: { contentId: path } });
    } else {
      navigationRef.current.navigate('Home', { screen: 'ListDetail', params: { listId: path } });
    }
  };

  // On a cold start (app opened directly via the link, not already
  // running), this fires from getInitialURL() in a useEffect that races
  // against NavigationContainer actually finishing its mount — the ref
  // can be non-null before it's "ready," and navigate() called on a
  // not-yet-ready ref is silently dropped. Without this guard, that's
  // exactly what "the app opens to the splash screen and then just lands
  // on Home instead of the shared title/list" looks like from the
  // outside — the navigation happened, harmlessly, into nothing. Poll
  // briefly instead of firing once and giving up (capped at ~5s so a
  // malformed link can't loop forever).
  if (navigationRef.current && navigationRef.isReady()) {
      console.log('[deep-linking] navigating immediately', { hostname, path });
    doNavigate();
    return;
  }
    console.log('[deep-linking] navigation queued until ready', { hostname, path });
  let attempts = 0;
  const interval = setInterval(() => {
    attempts += 1;
    if (navigationRef.current && navigationRef.isReady()) {
      clearInterval(interval);
        console.log('[deep-linking] queued navigation now firing', { hostname, path, attempts });
      doNavigate();
    } else if (attempts > 50) {
      clearInterval(interval);
        console.warn('[deep-linking] queued navigation abandoned after timeout', { hostname, path });
    }
  }, 100);
}

// Call once from RootNavigator, same shape as attachNotificationResponseHandler.
export function attachDeepLinkHandler(navigationRef) {
  console.log('[deep-linking] attachDeepLinkHandler called');
  // App opened directly via a link (cold start).
  Linking.getInitialURL().then((url) => {
    console.log('[deep-linking] getInitialURL resolved', { url });
    if (url) handleUrl(url, navigationRef);
  }).catch((error) => {
    console.error('[deep-linking] getInitialURL failed', { message: error?.message || String(error) });
  });

  // App was already running/backgrounded and a link came in.
  const sub = Linking.addEventListener('url', ({ url }) => {
    console.log('[deep-linking] live URL event', { url });
    handleUrl(url, navigationRef);
  });
  console.log('[deep-linking] URL listener attached');
  return () => {
    console.log('[deep-linking] detaching URL handler');
    sub.remove();
  };
}
