import AsyncStorage from '@react-native-async-storage/async-storage';

// Client-side rate limiting to protect the shared Firestore free-tier quota
// (Spark plan: 20K writes/day for the WHOLE project — shared by everyone in
// the friend group, not per-user). None of this is a hard server-side
// guarantee — a determined/broken client could still bypass it, and a real
// guarantee would need Firestore rules or a Cloud Function. What this DOES
// protect against, cheaply: one big IMDb import (hundreds/thousands of
// titles) accidentally burning a huge chunk of the group's shared daily
// quota in one run, and someone mis-tapping "Import" repeatedly.

const DAILY_WRITE_BUDGET = 15000; // stay well under the 20K/day cap, leaving headroom for normal app usage by everyone else
const WRITE_COUNTER_KEY = 'write_budget_daily';
const IMPORT_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes between import runs
const IMPORT_COOLDOWN_KEY = (uid) => `import_last_run_${uid}`;

function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

async function getWriteCounter() {
  try {
    const raw = await AsyncStorage.getItem(WRITE_COUNTER_KEY);
    if (!raw) return { day: todayKey(), count: 0 };
    const parsed = JSON.parse(raw);
    if (parsed.day !== todayKey()) return { day: todayKey(), count: 0 }; // new local day — reset
    return parsed;
  } catch {
    return { day: todayKey(), count: 0 };
  }
}

// Call BEFORE a bulk-write operation with how many writes it expects to make
// (worst case is fine — this is a guard rail, not a precise budget).
// Returns { allowed, remaining }.
export async function checkWriteBudget(estimatedWrites) {
  const counter = await getWriteCounter();
  const remaining = Math.max(0, DAILY_WRITE_BUDGET - counter.count);
  return { allowed: estimatedWrites <= remaining, remaining };
}

// Call AFTER writes actually happen (e.g. after each batch.commit()) so the
// running total stays accurate even if a bulk operation is cancelled partway
// through.
export async function recordWrites(n) {
  if (!n) return;
  const counter = await getWriteCounter();
  counter.count += n;
  AsyncStorage.setItem(WRITE_COUNTER_KEY, JSON.stringify(counter)).catch(() => {});
}

// Guards against spamming the IMDb import button. The import itself is
// already idempotent (already-imported titles are skipped on a re-run), so
// this is mainly a misclick/impatience guard — running it repeatedly back
// to back is still pure wasted reads for no benefit.
export async function checkImportCooldown(userId) {
  if (!userId) return { allowed: true, waitMs: 0 };
  try {
    const raw = await AsyncStorage.getItem(IMPORT_COOLDOWN_KEY(userId));
    const last = raw ? Number(raw) : 0;
    const elapsed = Date.now() - last;
    if (elapsed >= IMPORT_COOLDOWN_MS) return { allowed: true, waitMs: 0 };
    return { allowed: false, waitMs: IMPORT_COOLDOWN_MS - elapsed };
  } catch {
    return { allowed: true, waitMs: 0 };
  }
}

export async function recordImportRun(userId) {
  if (!userId) return;
  AsyncStorage.setItem(IMPORT_COOLDOWN_KEY(userId), String(Date.now())).catch(() => {});
}
