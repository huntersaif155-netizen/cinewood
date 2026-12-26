// Tests for canViewRating (services/db.js) — the single function every
// read site (ContentDetailScreen's review list, RatingsGridScreen,
// PublicProfileScreen, Home's friends' reviews feed) relies on to keep a
// rating's chosen visibility (RatingPrivacyScreen.js: everyone /
// exceptList / onlyList / none) actually enforced. A bug here is a real
// privacy leak, not just a display glitch — worth locking down with
// explicit cases for all 4 levels plus the "always see your own" rule.
//
// canViewRating is a pure function (no Firestore access), so this file
// skips db.js's usual Firestore-mock setup (see db.test.js) and mocks
// just enough of db.js's import surface for `require('../db')` to not
// explode at module-load time.

jest.mock('firebase/firestore', () => ({
  collection: jest.fn(), doc: jest.fn(), addDoc: jest.fn(), getDoc: jest.fn(),
  getDocs: jest.fn(), setDoc: jest.fn(), updateDoc: jest.fn(), deleteDoc: jest.fn(),
  query: jest.fn(), where: jest.fn(), orderBy: jest.fn(), limit: jest.fn(),
  startAfter: jest.fn(), onSnapshot: jest.fn(() => () => {}), serverTimestamp: jest.fn(),
  arrayUnion: jest.fn(), arrayRemove: jest.fn(), increment: jest.fn(),
  runTransaction: jest.fn(), writeBatch: jest.fn(), collectionGroup: jest.fn(),
  getCountFromServer: jest.fn(),
}));
jest.mock('../firebase', () => ({ db: {}, auth: {} }));
jest.mock('../notifications', () => ({ sendPushNotifications: jest.fn() }));
jest.mock('../analytics', () => ({ logEvent: jest.fn() }));
jest.mock('../usageLogger', () => ({ logOperation: jest.fn() }));
jest.mock('../tmdb', () => ({ getTrending: jest.fn() }));
jest.mock('../errorReporting', () => ({ captureException: jest.fn() }));
jest.mock('expo-file-system/legacy', () => ({ readAsStringAsync: jest.fn(), getInfoAsync: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn(),
}));

const { canViewRating } = require('../db');

const RATER = 'user-rater';
const FRIEND = 'user-friend';
const STRANGER = 'user-stranger';

describe('canViewRating', () => {
  test('the rater can always see their own rating, regardless of visibility', () => {
    for (const visibility of ['everyone', 'exceptList', 'onlyList', 'none']) {
      expect(canViewRating({ userId: RATER, visibility, visibilityUserIds: [] }, RATER)).toBe(true);
    }
  });

  test('"everyone" is visible to anyone', () => {
    const rating = { userId: RATER, visibility: 'everyone', visibilityUserIds: [] };
    expect(canViewRating(rating, FRIEND)).toBe(true);
    expect(canViewRating(rating, STRANGER)).toBe(true);
  });

  test('a rating with no visibility field at all defaults to "everyone" (pre-privacy-feature ratings)', () => {
    const rating = { userId: RATER };
    expect(canViewRating(rating, STRANGER)).toBe(true);
  });

  test('"none" (fully private) is visible to no one but the rater', () => {
    const rating = { userId: RATER, visibility: 'none', visibilityUserIds: [] };
    expect(canViewRating(rating, FRIEND)).toBe(false);
    expect(canViewRating(rating, STRANGER)).toBe(false);
  });

  test('"exceptList" hides it only from the listed people, visible to everyone else', () => {
    const rating = { userId: RATER, visibility: 'exceptList', visibilityUserIds: [FRIEND] };
    expect(canViewRating(rating, FRIEND)).toBe(false);
    expect(canViewRating(rating, STRANGER)).toBe(true);
  });

  test('"onlyList" shows it only to the listed people, hidden from everyone else', () => {
    const rating = { userId: RATER, visibility: 'onlyList', visibilityUserIds: [FRIEND] };
    expect(canViewRating(rating, FRIEND)).toBe(true);
    expect(canViewRating(rating, STRANGER)).toBe(false);
  });

  test('"onlyList" with an empty list is visible to nobody but the rater', () => {
    const rating = { userId: RATER, visibility: 'onlyList', visibilityUserIds: [] };
    expect(canViewRating(rating, FRIEND)).toBe(false);
  });

  test('returns false for a missing/null rating instead of throwing', () => {
    expect(canViewRating(null, FRIEND)).toBe(false);
    expect(canViewRating(undefined, FRIEND)).toBe(false);
  });
});
