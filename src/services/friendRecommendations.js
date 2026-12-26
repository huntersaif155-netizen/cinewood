import {
  doc, getDoc, setDoc, updateDoc, collection, addDoc, serverTimestamp,
} from 'firebase/firestore';
import { db } from './firebase';
import { logOperation } from './usageLogger';
import { recordSuccessfulRecommendation } from './badges';

// ----------------------------------------------------------------------------
// Friend-to-friend recommendations — deliberately separate from
// services/recommendations.js, which is the algorithmic "recommended for
// you" engine. This is one person explicitly telling one friend "watch
// this," and is what feeds Taste Maker / Influencer.
//
//   recommendations/{senderId}_{recipientId}_{contentId} = {
//     senderId, senderName, senderPhotoUrl,
//     recipientId,
//     contentId, contentName, posterUrl,
//     status: 'PENDING' | 'I_WILL' | 'NOT_FOR_ME',
//     createdAt, respondedAt,
//   }
//
// The doc id is deliberately deterministic (sender+recipient+content) —
// it's the spam guard: a second send for the same trio just fails to
// create a new doc (see sendRecommendation), so nobody can farm Taste
// Maker/Influencer progress by re-recommending the same title to the same
// friend over and over. A future "resend" feature would need to
// intentionally opt back into allowing that, per the spec.
//
// The actual notification lands in the recipient's existing inbox
// (users/{uid}/inbox — the same collection every other notification
// uses), tagged type: 'recommendation', so it shows up in the normal
// Notifications feed without a parallel delivery system.
// ----------------------------------------------------------------------------

function recommendationId(senderId, recipientId, contentId) {
  return `${senderId}_${recipientId}_${contentId}`;
}

// Called from ContentDetailScreen's "Recommend" -> friend-picker flow.
// `content` is whatever's already in state there — { id, name, thumbnailUrl }
// — so this never needs its own content read. Throws a friendly error if
// this exact sender+recipient+title combination was already sent (see
// spam-guard comment above) or if the recipient isn't actually a friend.
export async function sendRecommendation({ sender, recipientId, content }) {
  if (!sender?.uid || !recipientId || !content?.id) throw new Error('Missing recommendation details');

  // Only friends should be selectable — the friend-picker UI already only
  // lists friends, but this is the one point that actually enforces it,
  // rather than trusting the UI alone.
  const friendSnap = await getDoc(doc(db, 'users', sender.uid, 'friends', recipientId));
  if (!friendSnap.exists()) throw new Error('You can only recommend titles to friends.');

  const recId = recommendationId(sender.uid, recipientId, content.id);
  const recRef = doc(db, 'recommendations', recId);
  const existing = await getDoc(recRef);
  if (existing.exists()) {
    throw new Error('Already recommended — you already sent this title to this friend.');
  }

  const payload = {
    senderId: sender.uid,
    senderName: sender.displayName || 'Someone',
    senderPhotoUrl: sender.photoURL || null,
    recipientId,
    contentId: content.id,
    contentName: content.name,
    posterUrl: content.thumbnailUrl || null,
    status: 'PENDING',
    createdAt: serverTimestamp(),
  };
  await setDoc(recRef, payload);
  logOperation('write', 'recommendations', recId);

  // Land it in the recipient's inbox — same collection/read path as every
  // other notification (see NotificationsScreen), just a distinct `type`
  // and richer `extra` so it can render the poster + response buttons.
  await addDoc(collection(db, 'users', recipientId, 'inbox'), {
    type: 'recommendation',
    userId: sender.uid,
    userName: sender.displayName || 'Someone',
    contentId: content.id,
    contentName: content.name,
    message: `${sender.displayName || 'Someone'} recommended this to you`,
    extra: {
      recommendationId: recId,
      senderPhotoUrl: sender.photoURL || null,
      posterUrl: content.thumbnailUrl || null,
      status: 'PENDING',
    },
    createdAt: serverTimestamp(),
    read: false,
  });
  logOperation('write', 'users/inbox', recipientId);

  return recId;
}

// Called by the RECIPIENT from the notification card's "I will" / "Not for
// me" buttons. Updates the recommendation doc's status, mirrors that same
// status onto the inbox notification doc (so the card can show "You said:
// I will" instead of the buttons forever after), and — only for "I will" —
// credits the SENDER's Taste Maker/Influencer progress. "Not for me" never
// touches the recipient's own rating/watchlist; it's purely a response.
export async function respondToRecommendation({ recommendationId: recId, inboxId, recipientId, response }) {
  if (!['I_WILL', 'NOT_FOR_ME'].includes(response)) throw new Error('Invalid response');
  const recRef = doc(db, 'recommendations', recId);
  const recSnap = await getDoc(recRef);
  if (!recSnap.exists()) throw new Error('This recommendation no longer exists.');
  const rec = recSnap.data();
  if (rec.status !== 'PENDING') return rec.status; // already responded — no-op, not an error

  await updateDoc(recRef, { status: response, respondedAt: serverTimestamp() });
  logOperation('update', 'recommendations', recId);

  if (inboxId) {
    await updateDoc(doc(db, 'users', recipientId, 'inbox', inboxId), { 'extra.status': response }).catch(() => {});
  }

  if (response === 'I_WILL') {
    // Only a positive response counts toward Taste Maker/Influencer —
    // sending alone never does (see services/badges.js).
    recordSuccessfulRecommendation(rec.senderId, recipientId).catch(() => {});
  }

  return response;
}
