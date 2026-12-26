// Cinewood — disappearing messages cleanup worker
// ---------------------------------------------------------------------------
// Runs on your existing 15-minute Cron Trigger. Each run:
//   1. Authenticates as a Firebase service account (JWT -> OAuth2 access token)
//   2. Queries every chats/*/messages doc across ALL chats (a Firestore
//      "collection group" query) where expiresAt <= now
//   3. Hard-deletes them in batches via Firestore's REST batchWrite endpoint
//
// This does the same job Firebase Cloud Functions' scheduled functions would,
// without needing the Blaze plan — it talks to Firestore over its public
// REST API using a service account, same as the Admin SDK does under the hood.
//
// ---------------------------------------------------------------------------
// ONE-TIME SETUP (you said Cloudflare + the 15-min cron trigger are already
// done — these are the remaining steps):
//
// 1. Firestore composite index (REQUIRED — collection-group range queries
//    don't work without it):
//      Firebase Console -> Firestore Database -> Indexes -> Composite ->
//      Add index
//        Collection ID:     messages
//        Query scope:       Collection group
//        Fields:            expiresAt  Ascending
//      (Firestore may also just show you a direct "create this index" link
//      the first time the query below runs and fails — clicking it does
//      the same thing.)
//
// 2. Worker secrets (Cloudflare dashboard -> your Worker -> Settings ->
//    Variables -> add as "Secret", not plain text):
//      FIREBASE_SA_KEY         the ENTIRE contents of your Firebase service
//                               account JSON file, pasted as-is (Firebase
//                               Console -> Project Settings -> Service
//                               Accounts -> Generate new private key). This
//                               worker parses project_id/client_email/
//                               private_key out of it itself.
//      MANUAL_TRIGGER_SECRET   any random string you make up, used only for
//                               the manual-test endpoint below
//
// 3. Point the Cron Trigger at this file's default export (Workers ->
//    your Worker -> Settings -> Triggers -> Cron Triggers should already
//    list your 15-min schedule; just make sure this is the deployed script).
//
// 4. Test it immediately without waiting for the cron:
//      curl -X POST https://<your-worker>.workers.dev/run \
//        -H "X-Manual-Trigger: <MANUAL_TRIGGER_SECRET>"
//    Returns JSON like { "deleted": 3, "batches": 1 }.
// ---------------------------------------------------------------------------

const FIRESTORE_SCOPE = 'https://www.googleapis.com/auth/datastore';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const QUERY_PAGE_LIMIT = 300; // per runQuery call
const DELETE_CHUNK_SIZE = 400; // per batchWrite call (Firestore's own cap is 500)

function base64url(bytes) {
  let str = typeof bytes === 'string' ? bytes : btoa(String.fromCharCode(...new Uint8Array(bytes)));
  return str.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToArrayBuffer(pem) {
  const b64 = pem
    .replace(/-----BEGIN PRIVATE KEY-----/, '')
    .replace(/-----END PRIVATE KEY-----/, '')
    .replace(/\s+/g, '');
  const raw = atob(b64);
  const buf = new ArrayBuffer(raw.length);
  const view = new Uint8Array(buf);
  for (let i = 0; i < raw.length; i++) view[i] = raw.charCodeAt(i);
  return buf;
}

// Parses the one FIREBASE_SA_KEY secret (the full service-account JSON,
// pasted as-is) into its pieces. Called fresh each run rather than cached —
// parsing a small JSON blob is negligible next to the network calls below.
function getServiceAccount(env) {
  let sa;
  try {
    sa = JSON.parse(env.FIREBASE_SA_KEY);
  } catch (err) {
    throw new Error('FIREBASE_SA_KEY is not valid JSON — make sure the whole service-account file was pasted in, unmodified.');
  }
  if (!sa.project_id || !sa.client_email || !sa.private_key) {
    throw new Error('FIREBASE_SA_KEY is missing project_id/client_email/private_key — check the pasted JSON is the full file.');
  }
  return sa;
}

// Exchanges the service-account credentials for a short-lived OAuth2 access
// token, the same flow the Firebase Admin SDK does internally. Not cached
// across invocations on purpose — a scheduled run every 15 min is cheap
// enough that a fresh token each time keeps this simple and avoids any
// stale-token edge cases.
async function getAccessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT' };
  const claims = {
    iss: sa.client_email,
    scope: FIRESTORE_SCOPE,
    aud: TOKEN_URL,
    exp: now + 3600,
    iat: now,
  };
  const encHeader = base64url(btoa(JSON.stringify(header)));
  const encClaims = base64url(btoa(JSON.stringify(claims)));
  const signingInput = `${encHeader}.${encClaims}`;

  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(signingInput)
  );
  const jwt = `${signingInput}.${base64url(signature)}`;

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });
  if (!res.ok) {
    throw new Error(`Token exchange failed: ${res.status} ${await res.text()}`);
  }
  const data = await res.json();
  return data.access_token;
}

// One page of "every message doc, in any chat, whose expiresAt has passed".
// allDescendants:true is what makes this a collection-group query instead
// of scoping to one chat's messages subcollection.
async function queryExpiredMessages(accessToken, projectId) {
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:runQuery`;
  const body = {
    structuredQuery: {
      from: [{ collectionId: 'messages', allDescendants: true }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'expiresAt' },
          op: 'LESS_THAN_OR_EQUAL',
          value: { timestampValue: new Date().toISOString() },
        },
      },
      orderBy: [{ field: { fieldPath: 'expiresAt' }, direction: 'ASCENDING' }],
      limit: QUERY_PAGE_LIMIT,
    },
  };
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`runQuery failed: ${res.status} ${await res.text()}`);
  }
  const rows = await res.json();
  return rows.filter((r) => r.document).map((r) => r.document.name); // full resource paths
}

async function deleteDocs(accessToken, projectId, docNames) {
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:batchWrite`;
  let deleted = 0;
  for (let i = 0; i < docNames.length; i += DELETE_CHUNK_SIZE) {
    const chunk = docNames.slice(i, i + DELETE_CHUNK_SIZE);
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ writes: chunk.map((name) => ({ delete: name })) }),
    });
    if (!res.ok) {
      throw new Error(`batchWrite failed: ${res.status} ${await res.text()}`);
    }
    deleted += chunk.length;
  }
  return deleted;
}

async function runCleanup(env) {
  const sa = getServiceAccount(env);
  const accessToken = await getAccessToken(sa);
  let totalDeleted = 0;
  let batches = 0;
  // Loop: each pass finds up to QUERY_PAGE_LIMIT expired docs and deletes
  // them; since deleting shrinks the expired set, the next pass naturally
  // picks up whatever's left — no manual cursor bookkeeping needed. Capped
  // at 20 passes (6,000 messages) per run as a safety valve.
  for (let pass = 0; pass < 20; pass++) {
    const docNames = await queryExpiredMessages(accessToken, sa.project_id);
    if (docNames.length === 0) break;
    totalDeleted += await deleteDocs(accessToken, sa.project_id, docNames);
    batches += 1;
    if (docNames.length < QUERY_PAGE_LIMIT) break;
  }
  return { deleted: totalDeleted, batches };
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      runCleanup(env).catch((err) => console.error('Disappearing-messages cleanup failed:', err.message))
    );
  },

  // Manual trigger for testing — POST /run with header
  // X-Manual-Trigger: <MANUAL_TRIGGER_SECRET>
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/run' && request.method === 'POST') {
      const provided = request.headers.get('X-Manual-Trigger');
      if (!provided || provided !== env.MANUAL_TRIGGER_SECRET) {
        return new Response('Unauthorized', { status: 401 });
      }
      try {
        const result = await runCleanup(env);
        return new Response(JSON.stringify(result), { headers: { 'Content-Type': 'application/json' } });
      } catch (err) {
        return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
      }
    }
    return new Response('Cinewood disappearing-messages cleanup worker. POST /run to trigger manually.');
  },
};
