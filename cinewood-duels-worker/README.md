# Cinewood Duels Worker

Implements the Phase 1 design doc's Worker API + cron finalize job. Zero npm
dependencies (same as your existing `cinewood-cleanupp` worker) — Firestore
access is the REST API over a service-account JWT, Firebase ID token
verification is against Google's public JWKS, both hand-rolled, no Admin SDK
(Node-only, doesn't run on Workers).

## One-time setup

1. **Firestore composite indexes** — these queries need them; Firestore will
   also give you a direct "create this index" link the first time each one
   runs without it, which does the same thing:
   | Collection | Fields |
   |---|---|
   | `duelCandidates` | `status` ASC, `userA.uid` ASC, `updatedAt` DESC |
   | `duelCandidates` | `status` ASC, `userB.uid` ASC, `updatedAt` DESC |
   | `duels` | `public` ASC, `status` ASC, `startedAt` DESC *(repeat per sort field in routes/duels.js's `SORTS` map: `likeCount`, `messageCount`, `judgeVoteCountTotal`, `voteGapAbs`, `diff`, `finalizedAt`)* |
   | `duels` | `public` ASC, `contestants` ARRAY_CONTAINS, `startedAt` DESC *(Phase 5: personal duel history — `GET /v1/duels?contestantUid=...`)* |
   | `duels` | `status` ASC, `startedAt` ASC *(cron: auto-close idle)* |
   | `duels` | `status` ASC, `votingDeadline` ASC *(cron: finalize voting)* |
   | `judgeProfiles` | `isJudgeOfTheArena` ASC, `verifiedWins`/`titlesRatedCount`/`lastActiveAt` DESC |

2. **Worker secrets** (`npx wrangler secret put NAME`, or Dashboard → this
   Worker → Settings → Variables → add as *Secret*):
   - `FIREBASE_SA_KEY` — the entire service-account JSON (Firebase Console →
     Project Settings → Service Accounts → Generate new private key). Same
     value you already used for `cinewood-cleanupp` — reuse that key, or
     mint a second one scoped more narrowly if you'd rather keep the two
     Workers' credentials separate.
   - `MANUAL_TRIGGER_SECRET` — any random string, for the manual-test
     endpoint below.

3. **Deploy:**
   ```
   cd cinewood-duels-worker
   npx wrangler deploy
   ```
   Note the `*.workers.dev` URL it prints — that's the base URL the client
   app will call (Phase 3+).

4. **Test the cron job immediately** without waiting 5 minutes:
   ```
   curl -X POST https://cinewood-duels.<your-subdomain>.workers.dev/run \
     -H "X-Manual-Trigger: <MANUAL_TRIGGER_SECRET>"
   ```
   Returns `{ "autoClosed": 0, "finalized": 0 }` (or real numbers once
   there's live data).

5. **Test an authenticated route** (grab a fresh ID token from the app, e.g.
   `await auth.currentUser.getIdToken()` in a debug console):
   ```
   curl https://cinewood-duels.<your-subdomain>.workers.dev/v1/duels \
     -H "Authorization: Bearer <id-token>"
   ```

## appConfig/duels

Create this doc once in the Firebase Console (Firestore → `appConfig` →
add document, id `duels`) with your starting values — the Worker falls back
to sensible defaults (see `src/lib/config.js`'s `DEFAULTS`) for any field
you leave out:
```json
{
  "votingMode": "community",
  "winnerXp": 50,
  "participationXp": 10,
  "communityVoteMinimum": 5,
  "requireEmailVerified": true,
  "judgeOfTheArena": { "minWins": 30, "minHours": 3000, "minTitles": 300 }
}
```

## Firestore rules

`firestore-rules-duels-draft.txt` (from Phase 1, now updated with two
corrections made while building this) needs merging into your live
`firestore.rules` before the client can do ANY direct reads, or the
likeCount increment. Per your preference, once that's merged I'll give you
the `npx firebase deploy --only firestore:rules` command alongside the diff
— holding off until Phase 6 so rules aren't deployed piecemeal against a
client that doesn't exist yet.

## What's NOT here yet

- The client app (Phase 3–5) — nothing in `services/db.js` calls this
  Worker yet.
- `judgeReports` moderation actions (warn/suspend/revoke) — Phase 1 design
  §8 flagged this as a manual admin operation for now; no dashboard exists
  in this phase to drive it.
- Rate limiting — fine at Cinewood's current scale; worth a Cloudflare Rate
  Limiting rule on `/v1/duels/candidates` and `/v1/duels/*/messages`
  specifically before a wider launch, since those are the two
  highest-frequency routes.

## Phase 5 route changes

- `GET /v1/duels` now accepts `contestantUid` — filters to duels that uid
  is a contestant in (used for personal duel history). Needs the
  `contestants ARRAY_CONTAINS` composite index above the first time it runs.
- Judge reporting **moved**: `POST /v1/duels/:duelId/reports` →
  `POST /v1/judges/:reportedUid/reports`, with `duelId` now an optional
  body field instead of a required URL segment. If you'd already deployed
  Phase 2 and have anything calling the old path, it'll 404 — the client
  (`services/duelsApi.js`) was updated to match in the same delivery as
  this change.

## File map

```
src/
  index.js              routes + fetch/scheduled entry points
  lib/
    firestore.js         REST client: auth, CRUD, queries, transactions
    authVerify.js         Firebase ID token verification (JWKS)
    config.js              appConfig/duels reader, 30s cache
    response.js            JSON + error-handling helpers
  routes/
    candidates.js        POST/GET candidates, POST ignore
    duels.js             start, end, get, results, Arena feed
    messages.js          post debate message (see its header for the
                          Phase 1 §4/§5 inconsistency this resolves)
    votes.js              cast vote (eligibility + counters)
    invitations.js         invite a judge
    reports.js              report a judge
    judges.js                 judge directory (public fields only)
  cron/
    finalize.js          auto-close idle debates, finalize voting, award
                          XP, sync judge qualification — scheduled job
```
