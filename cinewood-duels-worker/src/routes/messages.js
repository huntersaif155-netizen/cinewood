// Cinewood Duels — POST /v1/duels/:duelId/messages
// ---------------------------------------------------------------------------
// CORRECTION over Phase 1 design doc: §4's API table listed this as a Worker
// route; §5's boundary table said messages should go direct-to-Firestore
// under rules instead (reusing the existing chat pattern). Those two
// disagreed. Resolving in favor of Worker-mediated, for one reason: it's the
// only way to atomically keep `duels/{duelId}.messageCount` (used by the
// Arena's "Most Discussed" sort, §6) in lock-step with the messages actually
// written, via a single transaction, without opening up a second
// client-trusted counter-increment rule. The participant's own Firestore
// listener on the messages subcollection still gives real-time updates once
// this write lands — reads stay direct-Firestore per §5, only the write
// moved. The draft rules file's `messages` block should be read as "read
// access only" going forward; I'll fold this correction into the design doc
// text itself before Phase 6.
// ---------------------------------------------------------------------------

import { getDoc, runQuery, runTransaction } from '../lib/firestore.js';
import { json, forbidden, notFound, validation } from '../lib/response.js';

const MAX_MESSAGE_LENGTH = 2000;
const RECENT_CLIENT_ID_CHECK = 20; // how many recent messages to scan for a duplicate clientMessageId

async function postMessage(request, env, caller, duelId) {
  const body = await request.json().catch(() => ({}));
  const { text, clientMessageId } = body;
  if (!text || typeof text !== 'string' || !text.trim()) throw validation('text is required');
  if (text.length > MAX_MESSAGE_LENGTH) throw validation(`text must be ${MAX_MESSAGE_LENGTH} characters or fewer`);
  if (!clientMessageId) throw validation('clientMessageId is required (for retry-safety)');

  const duel = await getDoc(env, `duels/${duelId}`);
  if (!duel) throw notFound('duel not found');
  if (!duel.contestants.includes(caller.uid)) throw forbidden('not a contestant in this duel');
  if (duel.status !== 'ongoing') throw Object.assign(new Error('this debate is no longer open for messages'), { code: 'FAILED_PRECONDITION' });

  // Retry-safety: if a message with this clientMessageId already exists
  // (client retried after a dropped response), return it instead of
  // double-posting. Scoped to this duel's messages, filtered by sender —
  // cheap because debate transcripts are small (not the whole app's chat history).
  // Same parent-path fix as candidates.js — parent is the parent document
  // (duels/{duelId}), the `messages` subcollection is named via `from` below.
  const dupes = await runQuery(env, `duels/${duelId}`, {
    from: [{ collectionId: 'messages' }],
    where: { compositeFilter: { op: 'AND', filters: [
      { fieldFilter: { field: { fieldPath: 'clientMessageId' }, op: 'EQUAL', value: { stringValue: clientMessageId } } },
      { fieldFilter: { field: { fieldPath: 'senderId' }, op: 'EQUAL', value: { stringValue: caller.uid } } },
    ] } },
    limit: 1,
  });
  if (dupes.length > 0) return json({ message: dupes[0] }, 200);

  const messageId = crypto.randomUUID();
  const now = new Date().toISOString();
  const message = { senderId: caller.uid, senderName: caller.name || null, senderAvatar: caller.picture || null, text: text.trim(), createdAt: now, clientMessageId };

  await runTransaction(env, async (tx) => {
    const current = await tx.get(`duels/${duelId}`);
    if (!current || current.status !== 'ongoing') {
      throw Object.assign(new Error('this debate is no longer open for messages'), { code: 'FAILED_PRECONDITION' });
    }
    tx.set(`duels/${duelId}/messages/${messageId}`, message);
    tx.update(`duels/${duelId}`, { messageCount: (current.messageCount || 0) + 1 });
  });

  return json({ message: { id: messageId, ...message } }, 201);
}

export { postMessage };
