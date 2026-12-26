// Cinewood Duels — Firebase ID token verification
// ---------------------------------------------------------------------------
// Workers can't use the Firebase Admin SDK's verifyIdToken (Node-only), so
// this does the same check it does internally:
//   1. Decode the JWT header to find which key (`kid`) signed it.
//   2. Fetch Google's public JWKS, find the matching key, import it, and
//      verify the RS256 signature over the token.
//   3. Validate standard claims: iss, aud (= your Firebase project ID), exp,
//      iat, and that `sub` (the uid) is non-empty.
// Keys are cached for the lifetime of the Worker isolate, honoring the
// Cache-Control max-age Google's endpoint returns, so a logged-in user's
// every request doesn't refetch the JWKS.
// ---------------------------------------------------------------------------

const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let cachedKeys = null; // { keys: Map<kid, CryptoKey>, expiresAt }

function base64urlToUint8Array(b64url) {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64url.length / 4) * 4, '=');
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function base64urlToJson(b64url) {
  return JSON.parse(new TextDecoder().decode(base64urlToUint8Array(b64url)));
}

async function getSigningKeys() {
  if (cachedKeys && cachedKeys.expiresAt > Date.now()) return cachedKeys.keys;

  const res = await fetch(JWKS_URL);
  if (!res.ok) throw new Error(`Failed to fetch Firebase JWKS: ${res.status}`);
  const { keys: jwks } = await res.json();

  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeMs = maxAgeMatch ? parseInt(maxAgeMatch[1], 10) * 1000 : 5 * 60 * 1000;

  const keys = new Map();
  for (const jwk of jwks) {
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    keys.set(jwk.kid, key);
  }
  cachedKeys = { keys, expiresAt: Date.now() + Math.min(maxAgeMs, 60 * 60 * 1000) };
  return keys;
}

// Returns { uid, email, emailVerified, name, picture } on success.
// Throws a plain Error with a short reason string on any failure — callers
// (see lib/response.js) turn that into a 401.
async function verifyFirebaseIdToken(idToken, projectId) {
  if (!idToken || typeof idToken !== 'string' || idToken.split('.').length !== 3) {
    throw new Error('malformed token');
  }
  const [headerB64, payloadB64, sigB64] = idToken.split('.');
  const header = base64urlToJson(headerB64);
  const payload = base64urlToJson(payloadB64);

  if (header.alg !== 'RS256') throw new Error('unexpected alg');

  const keys = await getSigningKeys();
  const key = keys.get(header.kid);
  if (!key) throw new Error('unknown signing key (kid) — Firebase may have rotated keys; cache will refresh on next request');

  const signatureOk = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    base64urlToUint8Array(sigB64),
    new TextEncoder().encode(`${headerB64}.${payloadB64}`)
  );
  if (!signatureOk) throw new Error('invalid signature');

  const now = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId) throw new Error('aud mismatch');
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) throw new Error('iss mismatch');
  if (typeof payload.exp !== 'number' || payload.exp < now) throw new Error('token expired');
  if (typeof payload.iat !== 'number' || payload.iat > now + 60) throw new Error('token iat in the future');
  if (!payload.sub) throw new Error('missing sub (uid)');

  return {
    uid: payload.sub,
    email: payload.email || null,
    emailVerified: !!payload.email_verified,
    name: payload.name || null,
    picture: payload.picture || null,
  };
}

async function requireAuth(request, env) {
  const header = request.headers.get('Authorization') || '';
  const match = header.match(/^Bearer (.+)$/);
  if (!match) throw Object.assign(new Error('missing bearer token'), { status: 401 });
  const sa = JSON.parse(env.FIREBASE_SA_KEY);
  try {
    return await verifyFirebaseIdToken(match[1], sa.project_id);
  } catch (err) {
    throw Object.assign(new Error(`invalid token: ${err.message}`), { status: 401 });
  }
}

export { verifyFirebaseIdToken, requireAuth };
