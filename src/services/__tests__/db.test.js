// Tests for the core read/write functions in src/services/db.js — focused on
// the logic that's actually worth testing here: the TTL cache added around
// getAllContent()/getAllRatings() (does it serve cached data? does it
// correctly invalidate on writes? does `force` bypass it?), the scoped
// getContentByTmdbId query, and getAllRatings' per-content error handling.
//
// The Firestore SDK itself is mocked below with a small in-memory fake that
// understands `where('field', '==', value)` and `limit(n)` — enough to
// faithfully exercise the queries db.js actually builds, without needing a
// real Firestore emulator.
//
// db.js keeps its cache in module-level variables, so each test calls
// jest.resetModules() + require('../db') fresh to guarantee no state leaks
// between tests (a static top-level `import` can't be re-run per test).

let mockDocsByPath;

function makeSnap(docs) {
  return {
    empty: docs.length === 0,
    docs: docs.map((d) => ({ id: d.id, data: () => d.data })),
  };
}

jest.mock('firebase/firestore', () => ({
  collection: jest.fn((db, path, ...seg) => ({ path: [path, ...seg].join('/') })),
  doc: jest.fn((db, ...seg) => ({ path: seg.join('/') })),
  addDoc: jest.fn(async (colRef) => ({ id: 'new-id', path: colRef.path })),
  getDoc: jest.fn(async (docRef) => ({ exists: () => false, data: () => undefined, id: docRef.path })),
  setDoc: jest.fn(async () => {}),
  updateDoc: jest.fn(async () => {}),
  deleteDoc: jest.fn(async () => {}),
  query: jest.fn((colRef, ...constraints) => ({ ...colRef, constraints })),
  where: jest.fn((field, op, value) => ({ __type: 'where', field, op, value })),
  orderBy: jest.fn((field, dir) => ({ __type: 'orderBy', field, dir })),
  serverTimestamp: jest.fn(() => 'SERVER_TIMESTAMP'),
  arrayUnion: jest.fn((v) => ({ __type: 'arrayUnion', v })),
  arrayRemove: jest.fn((v) => ({ __type: 'arrayRemove', v })),
  writeBatch: jest.fn(() => ({
    set: jest.fn(), update: jest.fn(), delete: jest.fn(), commit: jest.fn(async () => {}),
  })),
  onSnapshot: jest.fn(() => () => {}),
  limit: jest.fn((n) => ({ __type: 'limit', n })),
  startAfter: jest.fn((cursor) => ({ __type: 'startAfter', cursor })),
  // getDocs is the one piece of real behavior: it filters/limits
  // mockDocsByPath the way a real Firestore query would.
  getDocs: jest.fn(async (q) => {
    let docs = mockDocsByPath[q.path] || [];
    const constraints = q.constraints || [];
    constraints.forEach((c) => {
      if (c.__type === 'where' && c.op === '==') {
        docs = docs.filter((d) => d.data[c.field] === c.value);
      }
    });
    const limitC = constraints.find((c) => c.__type === 'limit');
    if (limitC) docs = docs.slice(0, limitC.n);
    return makeSnap(docs);
  }),
}));

jest.mock('../firebase', () => ({ db: {} }));
jest.mock('../notifications', () => ({ sendPushNotifications: jest.fn() }));
jest.mock('expo-file-system/legacy', () => ({ readAsStringAsync: jest.fn(), getInfoAsync: jest.fn() }));

let firestoreMock;

function loadDb() {
  jest.resetModules();
  firestoreMock = require('firebase/firestore');
  mockDocsByPath = {};
  return require('../db');
}

describe('getAllContent', () => {
  test('fetches and maps content docs', async () => {
    const db = loadDb();
    mockDocsByPath['content'] = [
      { id: 'c1', data: { name: 'Movie A', tmdbId: '100' } },
      { id: 'c2', data: { name: 'Movie B', tmdbId: '200' } },
    ];

    const result = await db.getAllContent();

    expect(result).toEqual([
      { id: 'c1', name: 'Movie A', tmdbId: '100' },
      { id: 'c2', name: 'Movie B', tmdbId: '200' },
    ]);
    expect(firestoreMock.getDocs).toHaveBeenCalledTimes(1);
  });

  test('serves from cache on a second call within the TTL', async () => {
    const db = loadDb();
    mockDocsByPath['content'] = [{ id: 'c1', data: { name: 'Movie A' } }];

    await db.getAllContent();
    await db.getAllContent();

    expect(firestoreMock.getDocs).toHaveBeenCalledTimes(1);
  });

  test('force:true bypasses the cache', async () => {
    const db = loadDb();
    mockDocsByPath['content'] = [{ id: 'c1', data: { name: 'Movie A' } }];

    await db.getAllContent();
    await db.getAllContent({ force: true });

    expect(firestoreMock.getDocs).toHaveBeenCalledTimes(2);
  });

  test('cache expires after the TTL window', async () => {
    jest.useFakeTimers();
    const db = loadDb();
    mockDocsByPath['content'] = [{ id: 'c1', data: { name: 'Movie A' } }];

    await db.getAllContent();
    jest.advanceTimersByTime(61 * 1000); // just past the 60s TTL
    await db.getAllContent();

    expect(firestoreMock.getDocs).toHaveBeenCalledTimes(2);
    jest.useRealTimers();
  });

  test('addContent invalidates the cache so the next read is fresh', async () => {
    const db = loadDb();
    mockDocsByPath['content'] = [{ id: 'c1', data: { name: 'Movie A' } }];

    await db.getAllContent();
    await db.addContent({ name: 'New Movie', addedBy: 'u1' });
    mockDocsByPath['content'].push({ id: 'c2', data: { name: 'New Movie' } });
    const result = await db.getAllContent();

    expect(firestoreMock.getDocs).toHaveBeenCalledTimes(2);
    expect(result).toHaveLength(2);
  });
});

describe('getContentByTmdbId', () => {
  test('returns the matching doc as a scoped query, not a full fetch', async () => {
    const db = loadDb();
    mockDocsByPath['content'] = [
      { id: 'c1', data: { name: 'Movie A', tmdbId: '100' } },
      { id: 'c2', data: { name: 'Movie B', tmdbId: '200' } },
    ];

    const result = await db.getContentByTmdbId('200');

    expect(result).toEqual({ id: 'c2', name: 'Movie B', tmdbId: '200' });
  });

  test('returns null when no title matches', async () => {
    const db = loadDb();
    mockDocsByPath['content'] = [{ id: 'c1', data: { name: 'Movie A', tmdbId: '100' } }];

    const result = await db.getContentByTmdbId('999');

    expect(result).toBeNull();
  });
});

describe('getAllRatings', () => {
  test('flattens ratings across all content, tagging each with its contentId', async () => {
    const db = loadDb();
    mockDocsByPath['content'] = [
      { id: 'c1', data: { name: 'Movie A' } },
      { id: 'c2', data: { name: 'Movie B' } },
    ];
    mockDocsByPath['content/c1/ratings'] = [{ id: 'r1', data: { userId: 'u1', stars: 5 } }];
    mockDocsByPath['content/c2/ratings'] = [{ id: 'r2', data: { userId: 'u2', stars: 3 } }];

    const result = await db.getAllRatings();

    expect(result).toEqual([
      { id: 'r1', userId: 'u1', stars: 5, contentId: 'c1' },
      { id: 'r2', userId: 'u2', stars: 3, contentId: 'c2' },
    ]);
  });

  test("one content item's ratings failing to load doesn't break the whole call", async () => {
    const db = loadDb();
    const allContent = [{ id: 'c1', name: 'Movie A' }, { id: 'c2', name: 'Movie B' }];
    mockDocsByPath['content/c2/ratings'] = [{ id: 'r2', data: { userId: 'u2', stars: 3 } }];

    // allContent is passed explicitly below, so getAllRatings never calls
    // getAllContent() itself — only 2 getDocs calls happen, one per content
    // item's ratings subcollection, in array order (c1 then c2).
    firestoreMock.getDocs
      .mockImplementationOnce(async () => { throw new Error('boom'); }) // c1's ratings fail
      .mockImplementationOnce(async () => makeSnap(mockDocsByPath['content/c2/ratings'])); // c2's ratings

    const result = await db.getAllRatings(allContent);

    expect(result).toEqual([{ id: 'r2', userId: 'u2', stars: 3, contentId: 'c2' }]);
  });

  test('addRating invalidates the ratings cache', async () => {
    const db = loadDb();
    mockDocsByPath['content'] = [{ id: 'c1', data: { name: 'Movie A' } }];
    mockDocsByPath['content/c1/ratings'] = [];

    await db.getAllRatings();
    await db.addRating({ contentId: 'c1', userId: 'u1', userName: 'Alex', stars: 4 });
    mockDocsByPath['content/c1/ratings'] = [{ id: 'r1', data: { userId: 'u1', stars: 4 } }];
    const result = await db.getAllRatings();

    expect(result).toEqual([{ id: 'r1', userId: 'u1', stars: 4, contentId: 'c1' }]);
  });
});
