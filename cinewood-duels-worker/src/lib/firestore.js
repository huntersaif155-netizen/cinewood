// Cinewood Duels — Firestore REST client
// ---------------------------------------------------------------------------
// Same approach as your existing disappearing-messages-cleanup worker: a
// Firebase service-account JSON is exchanged for a short-lived OAuth2 access
// token, then every Firestore operation goes over the public REST API
// (https://firestore.googleapis.com/v1/...) — no Admin SDK, since that's
// Node-only and Workers run on a different runtime.
//
// This module adds two things the cleanup worker didn't need:
//   1. Typed-value encode/decode, so route handlers work with plain JS
//      objects instead of Firestore's {stringValue:...}/{mapValue:...} wire
//      format directly.
//   2. Real multi-step transactions (beginTransaction -> reads -> commit),
//      needed for start/end/vote/finalize's "read current state, decide,
//      write" logic — the cleanup worker only ever deleted, so it never
//      needed this.
// ---------------------------------------------------------------------------

const FIRESTORE_SCOPE = 'https://www.googleapis.com/auth/datastore';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

function base64url(bytes) {
  const str = typeof bytes === 'string' ? bytes : btoa(String.fromCharCode(...new Uint8Array(bytes)));
  return str.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToArrayBuffer(pem) {
  const b64 = pem.replace(/-----BEGIN PRIVATE KEY-----/, '').replace(/-----END PRIVATE KEY-----/, '').replace(/\s+/g, '');
  const raw = atob(b64);
  const buf = new ArrayBuffer(raw.length);
  const view = new Uint8Array(buf);
  for (let i = 0; i < raw.length; i++) view[i] = raw.charCodeAt(i);
  return buf;
}

function getServiceAccount(env) {
  let sa;
  try {
    sa = JSON.parse(env.FIREBASE_SA_KEY);
  } catch {
    throw new Error('FIREBASE_SA_KEY is not valid JSON — paste the full service-account file, unmodified.');
  }
  if (!sa.project_id || !sa.client_email || !sa.private_key) {
    throw new Error('FIREBASE_SA_KEY is missing project_id/client_email/private_key.');
  }
  return sa;
}

// Cached per-isolate (module-level, survives across requests on the same
// Worker instance but never across deploys/cold-starts) so a burst of
// requests on one instance doesn't re-mint a token every single call —
// unlike the 15-min cron worker, this one serves live user traffic.
let cachedToken = null; // { accessToken, expiresAt, projectId }

async function getAccessToken(env) {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
    return cachedToken;
  }
  const sa = getServiceAccount(env);
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT' };
  const claims = { iss: sa.client_email, scope: FIRESTORE_SCOPE, aud: TOKEN_URL, exp: now + 3600, iat: now };
  const signingInput = `${base64url(btoa(JSON.stringify(header)))}.${base64url(btoa(JSON.stringify(claims)))}`;
  const key = await crypto.subtle.importKey('pkcs8', pemToArrayBuffer(sa.private_key), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(signingInput));
  const jwt = `${signingInput}.${base64url(signature)}`;

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  });
  if (!res.ok) throw new Error(`Firestore token exchange failed: ${res.status} ${await res.text()}`);
  const data = await res.json();
  cachedToken = { accessToken: data.access_token, expiresAt: Date.now() + (data.expires_in - 60) * 1000, projectId: sa.project_id };
  return cachedToken;
}

// ---------------------------------------------------------------------- //
// Typed-value encode/decode (Firestore REST wire format <-> plain JS)
// ---------------------------------------------------------------------- //

function encodeValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (v && v.__serverTimestamp__) return { timestampValue: new Date().toISOString() }; // see note in writes below
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encodeValue) } };
  if (typeof v === 'object') return { mapValue: { fields: encodeFields(v) } };
  throw new Error(`Cannot encode value for Firestore: ${JSON.stringify(v)}`);
}

function encodeFields(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue; // undefined means "don't set this field", not null
    fields[k] = encodeValue(v);
  }
  return fields;
}

function decodeValue(fv) {
  if (!fv) return null;
  if ('nullValue' in fv) return null;
  if ('booleanValue' in fv) return fv.booleanValue;
  if ('integerValue' in fv) return parseInt(fv.integerValue, 10);
  if ('doubleValue' in fv) return fv.doubleValue;
  if ('stringValue' in fv) return fv.stringValue;
  if ('timestampValue' in fv) return fv.timestampValue; // ISO string — callers do `new Date(...)` if needed
  if ('referenceValue' in fv) return fv.referenceValue;
  if ('arrayValue' in fv) return (fv.arrayValue.values || []).map(decodeValue);
  if ('mapValue' in fv) return decodeFields(fv.mapValue.fields || {});
  return null;
}

function decodeFields(fields) {
  const out = {};
  for (const [k, v] of Object.entries(fields)) out[k] = decodeValue(v);
  return out;
}

// Sentinel so route handlers can write `{ createdAt: SERVER_TIMESTAMP }`
// without importing Date logic themselves. Resolved to "now" at encode time
// above — not a true Firestore server-side timestamp (the REST API's
// transform writes support that, but mixing transforms into the same commit
// as regular field writes complicates the already-nontrivial transaction
// helper below for marginal benefit at Cinewood's scale). Flagging this as a
// deliberate simplification, not an oversight.
const SERVER_TIMESTAMP = { __serverTimestamp__: true };

function docPath(projectId, relativePath) {
  return `projects/${projectId}/databases/(default)/documents/${relativePath}`;
}

function fromDocument(doc) {
  if (!doc || !doc.name) return null;
  const id = doc.name.split('/').pop();
  return { id, _updateTime: doc.updateTime, _createTime: doc.createTime, ...decodeFields(doc.fields || {}) };
}

// ---------------------------------------------------------------------- //
// Basic CRUD (outside a transaction)
// ---------------------------------------------------------------------- //

async function getDoc(env, relativePath) {
  const { accessToken, projectId } = await getAccessToken(env);
  const res = await fetch(`https://firestore.googleapis.com/v1/${docPath(projectId, relativePath)}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`getDoc(${relativePath}) failed: ${res.status} ${await res.text()}`);
  return fromDocument(await res.json());
}

// `precondition`: undefined (upsert, no check), { exists: false } (create-only —
// fails if already present, used for the structural one-per-user docs), or
// { exists: true } (update-only).
async function setDoc(env, relativePath, data, precondition) {
  const { accessToken, projectId } = await getAccessToken(env);
  const url = new URL(`https://firestore.googleapis.com/v1/${docPath(projectId, relativePath)}`);
  // PATCH with no updateMask = full overwrite of all given fields (Firestore
  // REST quirk: an *empty* updateMask.fieldPaths means "replace nothing", so
  // we simply omit updateMask entirely for a full-document set).
  const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };
  const body = { fields: encodeFields(data) };
  if (precondition) body.currentDocument = precondition;
  const res = await fetch(url.toString(), { method: 'PATCH', headers, body: JSON.stringify(body) });
  if (res.status === 400 || res.status === 409) {
    const text = await res.text();
    if (text.includes('FAILED_PRECONDITION') || res.status === 409) {
      const err = new Error(`setDoc(${relativePath}) precondition failed (already exists or already gone)`);
      err.code = 'FAILED_PRECONDITION';
      throw err;
    }
    throw new Error(`setDoc(${relativePath}) failed: ${res.status} ${text}`);
  }
  if (!res.ok) throw new Error(`setDoc(${relativePath}) failed: ${res.status} ${await res.text()}`);
  return fromDocument(await res.json());
}

// Merge-update: only the given top-level fields, via updateMask.
async function updateDoc(env, relativePath, data, precondition) {
  const { accessToken, projectId } = await getAccessToken(env);
  const fieldPaths = Object.keys(data).map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
  const url = `https://firestore.googleapis.com/v1/${docPath(projectId, relativePath)}?${fieldPaths}`;
  const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };
  const body = { fields: encodeFields(data) };
  if (precondition) body.currentDocument = precondition;
  const res = await fetch(url, { method: 'PATCH', headers, body: JSON.stringify(body) });
  if (res.status === 409 || res.status === 400) {
    const text = await res.text();
    const err = new Error(`updateDoc(${relativePath}) precondition failed: ${text}`);
    err.code = 'FAILED_PRECONDITION';
    throw err;
  }
  if (!res.ok) throw new Error(`updateDoc(${relativePath}) failed: ${res.status} ${await res.text()}`);
  return fromDocument(await res.json());
}

async function deleteDoc(env, relativePath, precondition) {
  const { accessToken, projectId } = await getAccessToken(env);
  const url = new URL(`https://firestore.googleapis.com/v1/${docPath(projectId, relativePath)}`);
  if (precondition && precondition.exists !== undefined) url.searchParams.set('currentDocument.exists', String(precondition.exists));
  const res = await fetch(url.toString(), { method: 'DELETE', headers: { Authorization: `Bearer ${(await getAccessToken(env)).accessToken}` } });
  if (res.status === 404 || res.status === 409) {
    const err = new Error(`deleteDoc(${relativePath}) precondition failed`);
    err.code = 'FAILED_PRECONDITION';
    throw err;
  }
  if (!res.ok) throw new Error(`deleteDoc(${relativePath}) failed: ${res.status} ${await res.text()}`);
}

// structuredQuery per https://firebase.google.com/docs/firestore/reference/rest/v1/StructuredQuery
// `parent` is the path the query is relative to, e.g. '' for root collections
// like `duels`, or `duels/abc123` for a subcollection query scoped to one duel.
async function runQuery(env, parent, structuredQuery) {
  const { accessToken, projectId } = await getAccessToken(env);
  const url = `https://firestore.googleapis.com/v1/${docPath(projectId, parent)}:runQuery`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery }),
  });
  if (!res.ok) throw new Error(`runQuery failed: ${res.status} ${await res.text()}`);
  const rows = await res.json();
  return rows.filter((r) => r.document).map((r) => fromDocument(r.document));
}

// ---------------------------------------------------------------------- //
// Transactions
// ---------------------------------------------------------------------- //
// Usage:
//   await runTransaction(env, async (tx) => {
//     const duel = await tx.get(`duels/${duelId}`);
//     if (duel.status !== 'ongoing') return { conflict: true };
//     tx.update(`duels/${duelId}`, { status: 'in_jury', ... });
//     return { conflict: false };
//   });
// All tx.get() calls happen against a consistent snapshot; all tx.set/
// update/delete calls are buffered and sent together in one commit. If the
// commit is rejected because something `tx.get` read has since changed
// (Firestore detects this itself, server-side — that's what "transaction"
// means here), we retry the whole callback up to 3 times with jitter, same
// as the Admin SDK's own default transaction retry behavior.

async function beginTransaction(accessToken, projectId) {
  const res = await fetch(`https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:beginTransaction`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  if (!res.ok) throw new Error(`beginTransaction failed: ${res.status} ${await res.text()}`);
  return (await res.json()).transaction;
}

function makeTxWrite(projectId, kind, relativePath, data) {
  const name = `projects/${projectId}/databases/(default)/documents/${relativePath}`;
  if (kind === 'delete') return { delete: name };
  const write = { update: { name, fields: encodeFields(data) } };
  if (kind === 'update') write.updateMask = { fieldPaths: Object.keys(data) };
  return write;
}

async function runTransaction(env, callback, { retries = 3 } = {}) {
  const { accessToken, projectId } = await getAccessToken(env);
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const transaction = await beginTransaction(accessToken, projectId);
    const writes = [];
    const tx = {
      get: async (relativePath) => {
        const res = await fetch(`https://firestore.googleapis.com/v1/${docPath(projectId, relativePath)}`, {
          headers: { Authorization: `Bearer ${accessToken}`, 'X-Goog-Request-Params': `transaction=${transaction}` },
        });
        // NOTE: GET-with-transaction isn't natively supported by the simple
        // document-get endpoint, so reads inside a transaction go through
        // :batchGet instead — see batchGetOne below, which this delegates to.
        return batchGetOne(accessToken, projectId, relativePath, transaction);
      },
      set: (relativePath, data) => writes.push(makeTxWrite(projectId, 'set', relativePath, data)),
      update: (relativePath, data) => writes.push(makeTxWrite(projectId, 'update', relativePath, data)),
      delete: (relativePath) => writes.push(makeTxWrite(projectId, 'delete', relativePath)),
    };

    let result;
    try {
      result = await callback(tx);
    } catch (err) {
      // Callback threw on purpose (e.g. "not found") — no commit, just rethrow.
      throw err;
    }

    if (writes.length === 0) return result; // read-only transaction, nothing to commit

    const commitRes = await fetch(`https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:commit`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ writes, transaction }),
    });
    if (commitRes.ok) return result;

    const text = await commitRes.text();
    lastErr = new Error(`transaction commit failed: ${commitRes.status} ${text}`);
    // ABORTED (contention) is retryable; anything else (e.g. a handler's own
    // validation returning before any write) is not — surface it immediately.
    if (!text.includes('ABORTED') && commitRes.status !== 409) throw lastErr;
    await new Promise((r) => setTimeout(r, 50 + Math.random() * 150 * (attempt + 1)));
  }
  throw lastErr || new Error('transaction failed after retries');
}

async function batchGetOne(accessToken, projectId, relativePath, transaction) {
  const res = await fetch(`https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:batchGet`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ documents: [docPath(projectId, relativePath)], transaction }),
  });
  if (!res.ok) throw new Error(`batchGet(${relativePath}) failed: ${res.status} ${await res.text()}`);
  const [row] = await res.json();
  return row && row.found ? fromDocument(row.found) : null;
}

export {
  getAccessToken, getDoc, setDoc, updateDoc, deleteDoc, runQuery, runTransaction,
  encodeValue, decodeValue, SERVER_TIMESTAMP, fromDocument,
};
