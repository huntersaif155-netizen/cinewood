import { doc, getDoc, setDoc, deleteDoc } from 'firebase/firestore';
import { db } from './firebase';
import { logOperation } from './usageLogger';
import { recordPredictionResult } from './badges';

// ----------------------------------------------------------------------------
// Movie Psychic — "How do you think you'll rate this?", asked as an
// OPTIONAL step before submitting an actual rating. Storage is minimal by
// design: one small doc per (user, content) pair, deleted the moment it's
// resolved (matched against the real rating) — nothing lingers, and
// nothing is ever retroactively generated for ratings given before this
// feature existed (see checkAndResolvePrediction).
//
//   users/{uid}/predictions/{contentId} = { predicted: number, createdAt }
//
// A prediction "hits" when it lands within PREDICTION_TOLERANCE of the
// eventual actual rating.
// ----------------------------------------------------------------------------
export const PREDICTION_TOLERANCE = 1; // stars, 0-10 scale

// Used to decide whether to show the small "Predict your rating" button at
// all (hidden once a prediction already exists for this title, so it
// can't be overwritten) or the result message (once the actual rating
// exists — see checkAndResolvePrediction below and ContentDetailScreen).
export async function getPrediction(userId, contentId) {
  const ref = doc(db, 'users', userId, 'predictions', contentId);
  const snap = await getDoc(ref);
  return snap.exists() ? snap.data() : null;
}

export async function savePrediction(userId, contentId, predicted) {
  const ref = doc(db, 'users', userId, 'predictions', contentId);
  await setDoc(ref, { predicted, createdAt: new Date().toISOString() });
  logOperation('write', 'users/predictions', userId);
}

// Call right before submitting the ACTUAL rating. Looks up a prediction
// for this exact title — if there isn't one, this user simply didn't
// predict, which is a fully supported path (prediction is always
// optional, never required to rate normally). Resolves and deletes the
// prediction doc either way, so it's never double-counted on a later edit
// of the same rating.
export async function checkAndResolvePrediction(userId, contentId, actualStars) {
  const ref = doc(db, 'users', userId, 'predictions', contentId);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  const { predicted } = snap.data();
  await deleteDoc(ref);
  logOperation('delete', 'users/predictions', userId);
  const isCorrect = Math.abs(predicted - actualStars) <= PREDICTION_TOLERANCE;
  recordPredictionResult(userId, isCorrect).catch(() => {});
  return { predicted, isCorrect };
}
