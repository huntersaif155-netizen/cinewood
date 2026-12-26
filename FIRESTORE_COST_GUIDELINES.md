# Firestore cost guidelines

Cinewood is on the Firebase Spark (free) plan, which has **hard daily caps**,
not a bill that grows — hit the cap and the app stops working for everyone
until the quota resets. In August 2026 the app was hitting those caps with
almost no real users, from a handful of patterns below. All were fixed, but
new code can reintroduce the same shapes without anyone noticing until the
quota alarm goes off again. Check new read/write paths against this list
before shipping.

## The five patterns that caused it (and their fixes, for reference)

1. **N+1 reads.** `getUserRatings()` used to call `getAllContent()` +
   `getAllRatings()`, which did one separate `getDocs()` **per content
   title** just to filter down to one user's ratings client-side. Cost scaled
   with total catalog size, not with what the user actually rated, and it
   ran on every Profile/Home focus. Fixed with a `collectionGroup(db,
   'ratings').where('userId','==',uid)` query — one read instead of N.
   → **Rule:** if you're mapping an array of ids through `getDoc()`/
   `getDocs()` in a loop, stop. Batch with `where(documentId(), 'in',
   chunk)` (chunks of 30 — see `getUsersByIds` in `db.js`), or use a
   collection-group query, or denormalize the value you need.

2. **Unbounded collection reads.** `getRecentActivity()` read the *entire*
   `activity` collection, no `limit()`, forever growing as the app aged.
   Fixed with `limit(200)` + a short in-memory cache.
   → **Rule:** any collection that grows without bound (activity feeds,
   logs, messages, notifications) needs a `limit()` on every query against
   it, always. No exceptions for "it's small for now."

3. **No debounce on search-as-you-type.** `FriendsDropdown`'s search box
   called `searchUsers()` (a full `users` table scan) on every keystroke,
   with no debounce — a 5-letter search was 5 full table scans. Fixed with a
   300ms debounce and switching to the already-indexed username search.
   → **Rule:** any `onChangeText` that triggers a Firestore read needs a
   debounce (300ms is the standard here — see `FriendsScreen.js` /
   `FriendsDropdown.js`). Never fire a query per keystroke.

4. **Aggregation computed by reading everything, every time.** The
   Bayesian "Top Rated in Genre" score needs each title's rating count and
   average — that used to mean reading every title's `ratings` subcollection
   on every Home focus. Fixed by denormalizing `ratingCount`/`ratingSum`
   onto the `content` doc itself, updated transactionally in
   `addRating`/`editRating`/`deleteRating`, so scoring reads only the
   already-cached `getAllContent()` result.
   → **Rule:** if a value is read far more often than it changes (an
   average, a count, a "most recent X"), denormalize it onto the parent doc
   and update it transactionally on write, instead of recomputing it from
   the raw collection on every read. When you add a new denormalized field
   like this, remember `firestore.rules` needs to explicitly allow it in
   that doc's `affectedKeysOnly([...])` list, or the write will be silently
   rejected in production.

5. **Instrumentation that costs more than what it measures.**
   `usageLogger.js` wrote one full document per logged operation, plus
   several aggregate-counter writes, on every flush — for **every read in
   the app**, since `logOperation()` is called ~90 times across `db.js`.
   That meant a screen doing 10 reads also silently cost ~14+ writes just to
   log that it happened, roughly doubling total write volume. Fixed by only
   writing raw per-operation docs for `write`/`update`/`delete` (the rarer,
   more worth-auditing ones), keeping aggregate counters (via `increment()`)
   for everything, and widening the flush batching window.
   → **Rule:** telemetry/audit logging must never scale 1:1 with the
   operations it's watching, especially not for reads (the highest-volume
   op type by far). Aggregate counters, not one document per event.

## General check before adding a new Firestore call

Ask: **does this read/write's cost scale with the size of the whole app
(all users, all content, all history), or with the size of what the current
user is actually looking at?**

If the former, it will exhaust a Spark-plan daily quota quickly even with
very few active users — that's the exact failure mode above. If you can't
avoid an app-wide scan (e.g. `getPeopleOnCinewood`'s full `users` scan —
there's no good index for "everyone with privacy=everyone" without a paid
composite setup), cache it with a short TTL so concurrent/repeated views
don't each re-pay the full cost.

## Also worth doing before you need to worry about any of this

- Check `Settings → Firestore Usage` (developer-only) for current
  read/write/update/delete totals and the top collections/users consuming
  them, before and after any change to a hot path.
- If you add a new field that's read/written far more than it changes,
  denormalize it — don't wait until it's a quota problem.
- Debounce any user input that triggers a query.
- Cap every collection query with `limit()` unless you have a specific
  reason not to (e.g. you already know the result set is small and bounded,
  like a user's own friends list).
