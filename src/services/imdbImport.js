// IMDb → Cinewood library import.
//
// IMDb's own export gives two separate files from two separate pages:
//   • "Your ratings" export  -> ratings.csv    (has "Your Rating" + "Date Rated", no "Position")
//   • "Your watchlist" export -> watchlist.csv (has "Position" + "Created" + "Modified")
// Both share a "Const" column, which is the IMDb id (e.g. "tt0111161") — that's
// our primary matching key. This module parses either file locally, matches
// each title to a TMDb record, and writes only what's missing into Firestore
// in batches (so a 1000+ title library doesn't blow past the 500-write-per-batch
// Firestore limit or hang the UI on a single giant commit).

import { doc, collection, writeBatch, serverTimestamp, increment } from 'firebase/firestore';
import { db } from './firebase';
import { getAllContent, getUserRatings, getWatchlist } from './db';
import { findByImdbId, findBestTitleMatch, getRuntimeMinutes } from './tmdb';
import { checkWriteBudget, recordWrites, recordImportRun } from './rateLimiter';

const MAX_BATCH_OPS = 400; // stay comfortably under Firestore's 500-write cap
const MATCH_CONCURRENCY = 6; // parallel TMDb lookups per chunk
export const MAX_UNMATCHED_LOGGED = 50; // cap on titles surfaced in the UI summary

// ─── CSV parsing ─────────────────────────────────────────────────────────────

// Minimal, dependency-free CSV parser. Handles quoted fields, embedded commas,
// embedded newlines, and doubled-quote escaping ("") — all of which show up in
// IMDb's exports (genre lists, multi-director credits, titles with commas).
function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  for (let i = 0; i < normalized.length; i++) {
    const c = normalized[i];
    if (inQuotes) {
      if (c === '"') {
        if (normalized[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += c;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => !(r.length === 1 && r[0].trim() === ''));
}

function csvToRecords(text) {
  const rows = parseCsvRows(text);
  if (!rows.length) return { headers: [], records: [] };
  const headers = rows[0].map((h) => h.trim());
  const records = rows.slice(1).map((r) => {
    const obj = {};
    headers.forEach((h, idx) => { obj[h] = (r[idx] ?? '').trim(); });
    return obj;
  });
  return { headers, records };
}

// 'ratings' | 'watchlist' | 'unknown'
export function detectImdbFileKind(headers) {
  const set = new Set(headers);
  if (!set.has('Const')) return 'unknown';
  const hasPosition = set.has('Position') && set.has('Created');
  const hasYourRating = set.has('Your Rating') && set.has('Date Rated');
  if (hasPosition) return 'watchlist';
  if (hasYourRating) return 'ratings';
  return 'unknown';
}

function mediaTypeHintFrom(titleType) {
  return (titleType || '').toLowerCase().includes('tv') ? 'tv' : 'movie';
}

function normalizeRatingsRecords(records) {
  return records
    .filter((r) => r.Const && r['Your Rating'])
    .map((r) => ({
      imdbId: r.Const,
      title: r.Title || r['Original Title'] || 'Untitled',
      year: r.Year ? Number(r.Year) : null,
      mediaTypeHint: mediaTypeHintFrom(r['Title Type']),
      rating: Math.round(Number(r['Your Rating'])),
    }))
    .filter((r) => r.rating >= 1 && r.rating <= 10);
}

function normalizeWatchlistRecords(records) {
  return records
    .filter((r) => r.Const)
    .map((r) => ({
      imdbId: r.Const,
      title: r.Title || r['Original Title'] || 'Untitled',
      year: r.Year ? Number(r.Year) : null,
      mediaTypeHint: mediaTypeHintFrom(r['Title Type']),
    }));
}

// Parses a raw CSV string picked from the device against the expected kind
// ('ratings' | 'watchlist'). Returns either a successful analysis or a
// mismatch/unknown result the screen can turn into a friendly error.
export function analyzeImdbCsv(text, expectedKind) {
  const { headers, records } = csvToRecords(text);
  const actualKind = detectImdbFileKind(headers);

  if (actualKind === 'unknown' || records.length === 0) {
    return { ok: false, reason: 'unrecognized' };
  }
  if (actualKind !== expectedKind) {
    return { ok: false, reason: 'wrong_kind', actualKind };
  }

  if (expectedKind === 'ratings') {
    const normalized = normalizeRatingsRecords(records);
    return { ok: true, kind: 'ratings', count: normalized.length, records: normalized };
  }
  const normalized = normalizeWatchlistRecords(records);
  return { ok: true, kind: 'watchlist', count: normalized.length, records: normalized };
}

// Merges ratings + watchlist rows (from either or both files) into one record
// per title, keyed by IMDb id — a title present in both files becomes a single
// record with both a rating and inWatchlist:true, so it's only matched against
// TMDb once and can't be double-counted.
export function mergeImdbRecords(ratingsRecords = [], watchlistRecords = []) {
  const map = new Map();
  ratingsRecords.forEach((r) => {
    map.set(r.imdbId, {
      imdbId: r.imdbId, title: r.title, year: r.year, mediaTypeHint: r.mediaTypeHint,
      rating: r.rating, inWatchlist: false,
    });
  });
  watchlistRecords.forEach((r) => {
    const existing = map.get(r.imdbId);
    if (existing) existing.inWatchlist = true;
    else map.set(r.imdbId, {
      imdbId: r.imdbId, title: r.title, year: r.year, mediaTypeHint: r.mediaTypeHint,
      rating: null, inWatchlist: true,
    });
  });
  return Array.from(map.values());
}

// ─── Matching ────────────────────────────────────────────────────────────────

async function matchRecord(record) {
  let match = null;
  if (record.imdbId) {
    match = await findByImdbId(record.imdbId, record.mediaTypeHint).catch(() => null);
  }
  if (!match) {
    match = await findBestTitleMatch(record.title, record.year, record.mediaTypeHint).catch(() => null);
  }
  return match;
}

// ─── Import ──────────────────────────────────────────────────────────────────

// records: output of mergeImdbRecords.
// onProgress({ processed, total }): called after each chunk, for a determinate
// progress bar.
// shouldCancel(): checked between chunks; a batch already staged for the
// in-flight chunk is still committed before stopping, so partial progress is
// never lost or left half-written.
export async function runImdbImport({
  userId, userName, records, importRatings, importWatchlist, onProgress, shouldCancel,
}) {
  const summary = {
    ratingsImported: 0, ratingsSkipped: 0,
    watchlistImported: 0, watchlistSkipped: 0,
    notMatched: 0, unmatchedTitles: [], cancelled: false, budgetExceeded: false,
  };
  if (!records.length) return summary;

  // Worst case per record: 1 new content doc + 1 rating + 1 ratingCount/Sum
  // denormalization update + 1 watchlist entry + 1 runtime backfill = 5
  // writes. Overestimating on purpose — this is a guard rail against
  // burning the group's shared daily quota, not a precise prediction, so
  // it's fine (better) to bail a bit early.
  const { allowed, remaining } = await checkWriteBudget(records.length * 5);
  if (!allowed) {
    summary.budgetExceeded = true;
    summary.budgetRemaining = remaining;
    return summary;
  }

  recordImportRun(userId);

  const [allContent, watchlistEntries] = await Promise.all([
    getAllContent(),
    getWatchlist(userId),
  ]);
  // Was getAllRatings() (N reads for N titles) then filtering client-side
  // for just this user — getUserRatings is now a single collection-group
  // query and does exactly that already.
  const myRatings = await getUserRatings(userId, { allContent });

  const contentByTmdbId = new Map(
    allContent.filter((c) => c.tmdbId).map((c) => [String(c.tmdbId), c])
  );
  const ratedContentIds = new Set(myRatings.map((r) => r.content.id));
  const watchlistContentIds = new Set(watchlistEntries.map((w) => w.contentId));

  let batch = writeBatch(db);
  let opCount = 0;
  const commit = async () => {
    if (opCount === 0) return;
    await batch.commit();
    recordWrites(opCount);
    batch = writeBatch(db);
    opCount = 0;
    // Small pause between batch commits so a large import spreads its writes
    // out a little instead of firing commit after commit as fast as
    // possible — kinder to the shared quota and to Firestore's servers.
    await new Promise((resolve) => setTimeout(resolve, 200));
  };

  let processed = 0;

  for (let i = 0; i < records.length; i += MATCH_CONCURRENCY) {
    if (shouldCancel && shouldCancel()) { summary.cancelled = true; break; }

    const slice = records.slice(i, i + MATCH_CONCURRENCY);
    const matches = await Promise.all(slice.map((rec) => matchRecord(rec)));

    for (let j = 0; j < slice.length; j++) {
      const rec = slice[j];
      const match = matches[j];

      let contentDoc = match ? contentByTmdbId.get(String(match.tmdbId)) : null;

      if (!contentDoc) {
        if (!match) {
          summary.notMatched++;
          if (summary.unmatchedTitles.length < MAX_UNMATCHED_LOGGED) {
            summary.unmatchedTitles.push(rec.title);
          }
          console.warn(`[IMDb import] no TMDb match for "${rec.title}" (${rec.imdbId})`);
          continue;
        }
        // Fetched here (not carried on `match`) because the search/find
        // endpoints used for matching don't include runtime — only the
        // full movie/tv details endpoint does. Worth the extra call: without
        // it, a freshly-imported title wouldn't count toward "hours watched"
        // until the user happened to open its detail page.
        const runtimeMinutes = await getRuntimeMinutes(match.tmdbId, match.mediaType).catch(() => null);

        const ref = doc(collection(db, 'content'));
        const newDoc = {
          name: match.name,
          thumbnailUrl: match.posterUrl || null,
          year: match.year ? Number(match.year) : null,
          genres: match.genres || [],
          addedBy: userId,
          tmdbId: match.tmdbId,
          overview: match.overview || null,
          mediaType: match.mediaType || null,
          runtimeMinutes: runtimeMinutes || null,
          createdAt: serverTimestamp(),
        };
        batch.set(ref, newDoc);
        opCount++;
        contentDoc = { id: ref.id, ...newDoc };
        contentByTmdbId.set(String(match.tmdbId), contentDoc);
      } else if (!contentDoc.runtimeMinutes && match) {
        // This title already existed in the shared library (added by a
        // friend, or from browsing) but was never opened long enough to
        // have its runtime backfilled. Without this, only brand-new titles
        // from an import would ever count toward "hours watched" — which
        // in a shared library is most of them.
        const runtimeMinutes = await getRuntimeMinutes(match.tmdbId, match.mediaType).catch(() => null);
        if (runtimeMinutes) {
          batch.update(doc(db, 'content', contentDoc.id), { runtimeMinutes });
          opCount++;
          contentDoc = { ...contentDoc, runtimeMinutes };
          contentByTmdbId.set(String(match.tmdbId), contentDoc);
        }
      }

      if (importRatings && rec.rating) {
        if (ratedContentIds.has(contentDoc.id)) {
          summary.ratingsSkipped++;
        } else {
          const ratingRef = doc(collection(db, 'content', contentDoc.id, 'ratings'));
          batch.set(ratingRef, {
            userId,
            userName: userName || 'Someone',
            stars: rec.rating,
            recommendPercent: null,
            review: null,
            spoiler: false,
            edited: false,
            createdAt: serverTimestamp(),
          });
          opCount++;
          // addRating() denormalizes ratingCount/ratingSum onto the content
          // doc transactionally — this write path bypasses addRating
          // entirely (bulk-writing hundreds of ratings through it isn't
          // practical), so it has to do the same denormalization itself or
          // every imported rating would be invisible to anything reading
          // those fields (Top Rated in Genre, Hot Take's community-average
          // comparison for whoever rates this title next).
          batch.set(doc(db, 'content', contentDoc.id), {
            ratingCount: increment(1), ratingSum: increment(rec.rating),
          }, { merge: true });
          opCount++;
          summary.ratingsImported++;
          ratedContentIds.add(contentDoc.id);
        }
      }

      if (importWatchlist && rec.inWatchlist) {
        if (watchlistContentIds.has(contentDoc.id)) {
          summary.watchlistSkipped++;
        } else {
          const watchlistRef = doc(db, 'users', userId, 'watchlist', contentDoc.id);
          batch.set(watchlistRef, {
            contentId: contentDoc.id,
            contentName: contentDoc.name,
            thumbnailUrl: contentDoc.thumbnailUrl || null,
            addedAt: serverTimestamp(),
          });
          opCount++;
          summary.watchlistImported++;
          watchlistContentIds.add(contentDoc.id);
        }
      }

      if (opCount >= MAX_BATCH_OPS) await commit();
    }

    processed += slice.length;
    onProgress && onProgress({ processed, total: records.length });
  }

  await commit();
  return summary;
}
