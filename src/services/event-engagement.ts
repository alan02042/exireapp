// src/services/event-engagement.ts
'use client';

import { getAuth } from 'firebase/auth';
import type { CommentDoc } from '@/types/comment';

/** Helper: get current user's ID token (throws if not signed in). */
async function requireIdToken(): Promise<string> {
  const auth = getAuth();
  const user = auth.currentUser;
  if (!user) throw new Error('Not signed in');
  return user.getIdToken(/* forceRefresh */ false);
}

/* ─────────────────────────────────────────────
   Likes (event-level)
   ───────────────────────────────────────────── */

export type ToggleLikeResult = {
  success: true;
  data: { liked: boolean; viewerHasLiked: boolean; likesCount: number };
} | {
  success: false;
  message: string;
};

/**
 * Toggle like on an event.
 * Server POST endpoint already implements toggle semantics.
 */
export async function toggleLike(eventId: string): Promise<ToggleLikeResult> {
  try {
    if (!eventId) return { success: false, message: 'Missing eventId' };
    const idToken = await requireIdToken();

    const res = await fetch(`/api/events/${encodeURIComponent(eventId)}/like`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
      cache: 'no-store',
      credentials: 'same-origin',
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.success === false) {
      return { success: false, message: json?.message || 'Failed to toggle like' };
    }
    return { success: true, data: json.data };
  } catch (e: any) {
    return { success: false, message: e?.message || 'Failed to toggle like' };
  }
}

/* ─────────────────────────────────────────────
   Comments (create + list with cursor)
   ───────────────────────────────────────────── */

export type CreateEventCommentInput = {
  text: string;
  /** null or undefined = top-level */
  parentId?: string | null;
  /** if replying to a specific user (optional) */
  replyToUserId?: string | null;
};

export type CreateEventCommentResult = {
  success: true;
  data: { id: string };
} | {
  success: false;
  message: string;
};

/**
 * Create a comment (top-level when parentId is null/undefined; otherwise a reply).
 */
export async function createEventComment(
  eventId: string,
  input: CreateEventCommentInput
): Promise<CreateEventCommentResult> {
  try {
    if (!eventId) return { success: false, message: 'Missing eventId' };
    const { text, parentId = null, replyToUserId = null } = input || {};
    if (!text || !text.trim()) return { success: false, message: 'Text is required' };

    const idToken = await requireIdToken();

    const res = await fetch(`/api/events/${encodeURIComponent(eventId)}/comments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ text, parentId, replyToUserId }),
      cache: 'no-store',
      credentials: 'same-origin',
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.success === false) {
      return { success: false, message: json?.message || 'Failed to create comment' };
    }
    return { success: true, data: json.data };
  } catch (e: any) {
    return { success: false, message: e?.message || 'Failed to create comment' };
  }
}

export type ListEventCommentsParams = {
  /** null/undefined => top-level; otherwise replies for that parent */
  parentId?: string | null;
  /** server may cap; typical 20–100 */
  limit?: number;
  /** opaque cursor returned by previous call (if your API supports it) */
  cursor?: string;
};

export type ListEventCommentsResult = {
  success: true;
  data: {
    comments: CommentDoc[];
    nextCursor?: string;
  };
} | {
  success: false;
  message: string;
};

/**
 * List comments (top-level or replies) with optional cursor pagination.
 */
export async function listEventComments(
  eventId: string,
  params: ListEventCommentsParams = {}
): Promise<ListEventCommentsResult> {
  try {
    if (!eventId) return { success: false, message: 'Missing eventId' };

    const qp = new URLSearchParams();
    if (typeof params.parentId !== 'undefined') {
      // Normalize: null/'' => fetch top-level
      const v = params.parentId === null || params.parentId === '' ? '' : String(params.parentId);
      qp.set('parentId', v);
    }
    if (params.limit) qp.set('limit', String(params.limit));
    if (params.cursor) qp.set('cursor', String(params.cursor));

    // Auth is optional for GET, but attach token if present to get viewerHasLiked flags
    const headers: Record<string, string> = {};
    try {
      const auth = getAuth();
      const u = auth.currentUser;
      if (u) headers.Authorization = `Bearer ${await u.getIdToken(false)}`;
    } catch {}

    const res = await fetch(`/api/events/${encodeURIComponent(eventId)}/comments?${qp.toString()}`, {
      method: 'GET',
      headers,
      cache: 'no-store',
      credentials: 'same-origin',
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.success === false) {
      return { success: false, message: json?.message || 'Failed to fetch comments' };
    }

    const { comments = [], nextCursor } = (json.data || {}) as {
      comments: CommentDoc[];
      nextCursor?: string;
    };

    return { success: true, data: { comments, nextCursor } };
  } catch (e: any) {
    return { success: false, message: e?.message || 'Failed to fetch comments' };
  }
}
