// Stops the tab pager (Home / Explore / Chats / Profile) from stealing a
// horizontal swipe that started on a card carousel.
//
// The pager reacts to any sideways drag, including one that begins on a
// poster row and drifts past the end of it. Horizontal lists spread
// `tabSwipeGuardProps` onto themselves, which locks tab swiping from the moment
// a finger lands on the list until it lifts. The tab navigator reads the lock
// (see MainTabs in navigation/RootNavigator.js) and turns swiping off while it
// is held. A failsafe timer releases the lock if a touch-end is ever missed, so
// tab swiping can never stay switched off by accident.

let locked = false;
let failsafe = null;
const listeners = new Set();

function emit() { listeners.forEach((l) => l()); }

function lock() {
  if (failsafe) clearTimeout(failsafe);
  failsafe = setTimeout(unlock, 3000);
  if (!locked) { locked = true; emit(); }
}

function unlock() {
  if (failsafe) { clearTimeout(failsafe); failsafe = null; }
  if (locked) { locked = false; emit(); }
}

export function subscribeTabSwipeLock(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function isTabSwipeLocked() { return locked; }

// One shared object, so spreading it onto a list never changes its props between renders.
export const tabSwipeGuardProps = {
  onTouchStart: lock,
  onTouchEnd: unlock,
  onTouchCancel: unlock,
  onScrollEndDrag: unlock,
};
