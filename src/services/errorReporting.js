// Thin wrapper around @sentry/react-native so the rest of the app never
// touches Sentry directly. Safe to import and call even before the package
// is installed or a DSN is set — everything becomes a no-op (with a console
// fallback) instead of throwing, so this can ship ahead of Sentry actually
// being configured.
//
// Setup (once you're ready to turn this on):
//   1. npx expo install @sentry/react-native
//   2. Create a free project at https://sentry.io — get your DSN.
//   3. Set SENTRY_DSN below (or better, read it from app.json "extra" /
//      an env var, so it isn't hardcoded in source).
//   4. Add the Sentry Expo config plugin to app.json's "plugins" array:
//        "@sentry/react-native/expo"
//      (needed for source maps, so stack traces show real file/line info).
//   5. Call initErrorReporting() once, as early as possible in App.js.

const SENTRY_DSN = 'https://f837b7a1c66f12cef7d3f4b25b7cc580@o4511847376158720.ingest.us.sentry.io/4511847380942848'; // TODO: paste your Sentry DSN here once you've created a project

let Sentry = null;
let initialized = false;

export function initErrorReporting() {
  if (!SENTRY_DSN) {
    if (__DEV__) console.log('[errorReporting] No SENTRY_DSN set — crash reporting disabled.');
    return;
  }
  try {
    // Required — require, not import, so a missing package doesn't crash
    // app startup before this function even runs.
    Sentry = require('@sentry/react-native');
    Sentry.init({
      dsn: SENTRY_DSN,
      tracesSampleRate: 0.2,
      // Friend-group app, not a public product — no need to capture every
      // breadcrumb tap; keep this focused on actual errors.
      enableAutoSessionTracking: true,
    });
    initialized = true;
  } catch (err) {
    console.warn('[errorReporting] @sentry/react-native not installed yet — run `npx expo install @sentry/react-native`.');
  }
}

export function captureException(error, context) {
  if (initialized && Sentry) {
    Sentry.captureException(error, context ? { extra: context } : undefined);
  } else if (__DEV__) {
    console.error('[errorReporting]', error, context || '');
  }
}

export function setUser(user) {
  if (initialized && Sentry) {
    Sentry.setUser(user ? { id: user.uid, username: user.displayName } : null);
  }
}