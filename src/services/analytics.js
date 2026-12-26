// Thin wrapper around @react-native-firebase/analytics.
//
// IMPORTANT: this project's firebase.js uses the Firebase WEB SDK (the
// `firebase` npm package) — that's what Expo's managed workflow normally
// uses, and it's fine for Auth/Firestore. But `firebase/analytics` (the web
// version) does NOT work in React Native: it depends on browser APIs
// (window, IndexedDB, gtag.js) that don't exist in a mobile JS engine.
// Real Firebase Analytics on mobile requires the separate, NATIVE
// @react-native-firebase/analytics package — which means this needs a real
// EAS build to take effect, not just a Metro/JS reload, since it's native
// code rather than a JS-only package like the rest of this app's Firebase
// usage.
//
// Setup (once you're ready to turn this on):
//   1. npx expo install @react-native-firebase/app @react-native-firebase/analytics
//   2. In the Firebase console, add an Android app (and/or iOS app) to your
//      existing project — download google-services.json (Android) and/or
//      GoogleService-Info.plist (iOS).
//   3. Place those files at the project root and reference them in app.json:
//        "android": { "googleServicesFile": "./google-services.json" }
//        "ios": { "googleServicesFile": "./GoogleService-Info.plist" }
//   4. Add "@react-native-firebase/app" to app.json's "plugins" array.
//   5. Run a fresh EAS build (`eas build --profile development --platform android`)
//      — this is a native module, so your current dev build won't have it
//      until you rebuild and reinstall.
//
// Until all of that's done, every function below is a safe no-op.

let analyticsModule = null;

function getAnalytics() {
  if (analyticsModule) return analyticsModule;
  try {
    analyticsModule = require('@react-native-firebase/analytics').default();
    return analyticsModule;
  } catch {
    return null;
  }
}

export function logEvent(name, params) {
  const analytics = getAnalytics();
  if (analytics) {
    analytics.logEvent(name, params).catch(() => {});
  } else if (__DEV__) {
    console.log('[analytics:noop]', name, params || '');
  }
}

export function logScreenView(screenName) {
  const analytics = getAnalytics();
  if (analytics) {
    analytics.logScreenView({ screen_name: screenName, screen_class: screenName }).catch(() => {});
  } else if (__DEV__) {
    console.log('[analytics:noop] screen_view', screenName);
  }
}

export function setAnalyticsUser(userId) {
  const analytics = getAnalytics();
  if (analytics) {
    analytics.setUserId(userId || null).catch(() => {});
  }
}
