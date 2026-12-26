// RootNavigator switches between the signed-in app and the auth flow purely
// based on Firebase's `user` (null or not). Account deletion needs to show a
// "your account was deleted" screen AFTER the user becomes null — but by
// then everything nested under the signed-in tree (including whatever
// screen triggered the deletion) has already unmounted.
//
// The fix: tell RootNavigator "an account was just deleted" a moment BEFORE
// calling Firebase's deleteUser(), via this tiny pub/sub. RootNavigator
// flips a piece of state synchronously, so by the time the auth listener
// fires with `null`, it already knows to render the goodbye screen instead
// of jumping straight to the login screen.
let listeners = [];

export function markAccountJustDeleted() {
  listeners.forEach((l) => l());
}

export function subscribeAccountDeleted(callback) {
  listeners.push(callback);
  return () => {
    listeners = listeners.filter((l) => l !== callback);
  };
}
