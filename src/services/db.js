import {
  collection,
  addDoc,
  getDocs,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  orderBy,
  serverTimestamp,
  arrayUnion,
  arrayRemove,
} from 'firebase/firestore';
import * as FileSystem from 'expo-file-system/legacy';
import { db } from './firebase';

const CLOUDINARY_CLOUD_NAME = 'mwg90ii5';
const CLOUDINARY_UPLOAD_PRESET = 'Cinewood';

// Uploads a local image (from image picker) to Cloudinary and returns a
// shared URL that every friend can see (free, no card needed).
// Uses base64 encoding to reliably handle both content:// (Android) and
// file:// (iOS) URIs — the raw-URI FormData approach silently fails on many devices.
export async function uploadThumbnail(localUri) {
  const base64 = await FileSystem.readAsStringAsync(localUri, { encoding: 'base64' });

  const ext = localUri.split('?')[0].split('.').pop()?.toLowerCase() ?? 'jpg';
  const mime =
    ext === 'png' ? 'image/png'
    : ext === 'webp' ? 'image/webp'
    : ext === 'heic' || ext === 'heif' ? 'image/heic'
    : 'image/jpeg';

  const formData = new FormData();
  formData.append('file', `data:${mime};base64,${base64}`);
  formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`,
    { method: 'POST', body: formData }
  );
  const data = await response.json();
  if (!data.secure_url) throw new Error(data.error?.message || 'Image upload failed');
  return data.secure_url;
}

// --- Content ---
export async function addContent({ name, thumbnailUrl, year, genres, addedBy, tmdbId, overview, mediaType }) {
  return addDoc(collection(db, 'content'), {
    name,
    thumbnailUrl: thumbnailUrl || null,
    year,
    genres,
    addedBy,
    tmdbId: tmdbId || null,
    overview: overview || null,
    mediaType: mediaType || null,
    createdAt: serverTimestamp(),
  });
}

export async function getContentByTmdbId(tmdbId) {
  const all = await getAllContent();
  return all.find((c) => c.tmdbId === String(tmdbId)) || null;
}

export async function updateContentThumbnail(contentId, thumbnailUrl) {
  const ref = doc(db, 'content', contentId);
  return updateDoc(ref, { thumbnailUrl });
}

export async function getAllContent() {
  const q = query(collection(db, 'content'), orderBy('createdAt', 'desc'));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function getContentById(contentId) {
  const ref = doc(db, 'content', contentId);
  const snap = await getDoc(ref);
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

// Delete content and all its subcollections (ratings + comments)
export async function deleteContent(contentId) {
  const ratingsSnap = await getDocs(collection(db, 'content', contentId, 'ratings'));
  for (const rDoc of ratingsSnap.docs) {
    const commentsSnap = await getDocs(
      collection(db, 'content', contentId, 'ratings', rDoc.id, 'comments')
    );
    for (const cDoc of commentsSnap.docs) await deleteDoc(cDoc.ref);
    await deleteDoc(rDoc.ref);
  }
  await deleteDoc(doc(db, 'content', contentId));
}

// Search for content with the same name (case-insensitive). Returns matching docs.
export async function searchContentByName(name) {
  const all = await getAllContent();
  const lower = name.trim().toLowerCase();
  return all.filter((c) => c.name?.trim().toLowerCase() === lower);
}

// --- Ratings (one per user per content, editable) ---
export async function addRating({ contentId, userId, userName, stars, oneWord, recommend, review }) {
  return addDoc(collection(db, 'content', contentId, 'ratings'), {
    userId,
    userName,
    stars,
    oneWord: oneWord || null,
    recommend: recommend || null,
    review: review || null,
    edited: false,
    createdAt: serverTimestamp(),
  });
}

export async function editRating(contentId, ratingId, updates) {
  const ref = doc(db, 'content', contentId, 'ratings', ratingId);
  return updateDoc(ref, { ...updates, edited: true });
}

export async function getRatingsForContent(contentId) {
  const q = query(collection(db, 'content', contentId, 'ratings'), orderBy('createdAt', 'desc'));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// Get all ratings by a specific user across all content. Fine for small friend groups.
export async function getUserRatings(userId) {
  const allContent = await getAllContent();
  const results = [];
  for (const c of allContent) {
    const ratings = await getRatingsForContent(c.id);
    const userRating = ratings.find((r) => r.userId === userId);
    if (userRating) results.push({ content: c, rating: userRating });
  }
  return results;
}

// --- Activity feed ---
export async function logActivity({ type, userId, userName, contentId, contentName, extra }) {
  return addDoc(collection(db, 'activity'), {
    type,
    userId,
    userName,
    contentId,
    contentName,
    extra: extra || null,
    createdAt: serverTimestamp(),
  });
}

export async function getRecentActivity() {
  const q = query(collection(db, 'activity'), orderBy('createdAt', 'desc'));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// --- Comments on a review ---
export async function addComment(contentId, ratingId, { userId, userName, text }) {
  return addDoc(collection(db, 'content', contentId, 'ratings', ratingId, 'comments'), {
    userId,
    userName,
    text,
    likedBy: [],
    dislikedBy: [],
    createdAt: serverTimestamp(),
  });
}

export async function getComments(contentId, ratingId) {
  const q = query(
    collection(db, 'content', contentId, 'ratings', ratingId, 'comments'),
    orderBy('createdAt', 'asc')
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// Toggle like or dislike on a comment. Removes the opposite reaction if switching.
export async function toggleCommentReaction(contentId, ratingId, commentId, userId, type) {
  const ref = doc(db, 'content', contentId, 'ratings', ratingId, 'comments', commentId);
  const snap = await getDoc(ref);
  const data = snap.data() || {};
  const likedBy = data.likedBy || [];
  const dislikedBy = data.dislikedBy || [];

  if (type === 'like') {
    const already = likedBy.includes(userId);
    await updateDoc(ref, {
      likedBy: already ? arrayRemove(userId) : arrayUnion(userId),
      dislikedBy: arrayRemove(userId),
    });
  } else {
    const already = dislikedBy.includes(userId);
    await updateDoc(ref, {
      dislikedBy: already ? arrayRemove(userId) : arrayUnion(userId),
      likedBy: arrayRemove(userId),
    });
  }
}
export async function toggleReviewReaction(contentId, ratingId, userId, type) {
  const ref = doc(db, 'content', contentId, 'ratings', ratingId);
  const snap = await getDoc(ref);
  const data = snap.data() || {};
  const likedBy = data.likedBy || [];
  const dislikedBy = data.dislikedBy || [];

  if (type === 'like') {
    const already = likedBy.includes(userId);
    await updateDoc(ref, {
      likedBy: already ? arrayRemove(userId) : arrayUnion(userId),
      dislikedBy: arrayRemove(userId),
    });
  } else {
    const already = dislikedBy.includes(userId);
    await updateDoc(ref, {
      dislikedBy: already ? arrayRemove(userId) : arrayUnion(userId),
      likedBy: arrayRemove(userId),
    });
  }
}

// --- Watchlist (stored as users/{userId}/watchlist/{contentId}) ---
export async function addToWatchlist(userId, { contentId, contentName, thumbnailUrl }) {
  const ref = doc(db, 'users', userId, 'watchlist', contentId);
  return setDoc(ref, { contentId, contentName, thumbnailUrl: thumbnailUrl || null, addedAt: serverTimestamp() });
}

export async function removeFromWatchlist(userId, contentId) {
  const ref = doc(db, 'users', userId, 'watchlist', contentId);
  return deleteDoc(ref);
}

export async function getWatchlist(userId) {
  const q = query(collection(db, 'users', userId, 'watchlist'), orderBy('addedAt', 'desc'));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...d.data() }));
}

export async function isInWatchlist(userId, contentId) {
  const ref = doc(db, 'users', userId, 'watchlist', contentId);
  const snap = await getDoc(ref);
  return snap.exists();
}
