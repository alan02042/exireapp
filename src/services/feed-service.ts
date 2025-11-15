// src/services/feed-service.ts
// Client-only helpers that call API routes (no Firestore/admin here)

import { getAuth } from 'firebase/auth';

export type CreatePostClientPayload = {
  /** App-wide id (Firebase UID) */
  id: string;
  content: string;
  tags?: string[];
  imageUrl?: string | null;
  location?: string | null;
  wallSlug?: string | null;
  author: {
    /** App-wide id (Firebase UID) */
    id: string;
    name: string | null;
    handle: string | null;
    avatarUrl: string | null;
  };
  // Optional denormalized fallbacks
  authorId?: string;
  authorName?: string | null;
  authorHandle?: string | null;
  authorAvatarUrl?: string | null;
};

/**
 * Create a post via API (delegates to server-side post-service).
 * NOTE: Your CreatePostForm already POSTs to /api/posts/create directly.
 * Keep this for reuse elsewhere or swap the form to use it later.
 */
export async function createPostClient(
  payload: CreatePostClientPayload
): Promise<{ success: boolean; id?: string }> {
  const auth = getAuth();
  const idToken = await auth.currentUser?.getIdToken();

  const res = await fetch('/api/posts/create', {
    method: 'POST',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || 'Failed to create post.');
  }
  return (await res.json()) as { success: boolean; id?: string };
}

/**
 * Toggle like via API; server derives actor from ID token
 * and uses toggleLikeOnPost (admin) under the hood.
 */
export async function toggleLikeOnPostClient(
  postId: string
): Promise<{ liked: boolean; likes: number }> {
  const auth = getAuth();
  const idToken = await auth.currentUser?.getIdToken();

  const res = await fetch(`/api/posts/${postId}/like`, {
    method: 'POST',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
    },
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || 'Failed to toggle like.');
  }
  return (await res.json()) as { liked: boolean; likes: number };
}
