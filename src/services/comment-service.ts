// src/services/comment-service.ts
// (client-only helpers for comments)

import type { CommentDoc, NewCommentPayload } from '@/types/comment';
import type { ApiResponse, ApiPaginatedResponse, LikeCommentResponseData } from '@/types/api';
import { MAX_REPLY_DEPTH, MAX_DIRECT_REPLIES } from '@/types/comment';
import { getAuth } from 'firebase/auth';
import '@/lib/firebase';

/* ----------------------------- helpers ---------------------------------- */

async function requireIdToken(): Promise<string> {
  const token = await getAuth().currentUser?.getIdToken();
  if (!token) throw new Error('Not signed in');
  return token;
}

async function maybeIdToken(): Promise<string | null> {
  try {
    const u = getAuth().currentUser;
    if (!u) return null;
    return await u.getIdToken();
  } catch {
    return null;
  }
}

async function parseJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Invalid JSON (${res.status})`);
  }
}

function assertSuccess<T>(payload: ApiResponse<T>): T {
  if (payload && (payload as any).success === true) return (payload as any).data as T;
  const msg =
    (payload as any)?.message ??
    (typeof (payload as any) === 'object' ? 'Request failed' : String(payload));
  throw new Error(msg);
}

// Normalize any Firestore-ish timestamp for client sorting
function toMillis(ts: any): number {
  if (!ts) return 0;
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts.toDate === 'function') return ts.toDate().getTime();
  if ('_seconds' in ts && '_nanoseconds' in ts) return ts._seconds * 1000 + Math.floor(ts._nanoseconds / 1e6);
  if ('seconds' in ts && 'nanoseconds' in ts) return ts.seconds * 1000 + Math.floor(ts.nanoseconds / 1e6);
  return 0;
}

/* ----------------------------- reply guards ----------------------------- */

export function getDepth(c: Partial<CommentDoc>): 0 | 1 | 2 {
  const d = (c as any)?.depth;
  if (typeof d === 'number') return Math.max(0, Math.min(2, d)) as 0 | 1 | 2;
  return (c as any)?.parentId ? 1 : 0;
}

export function canReply(parent: Partial<CommentDoc>): { allowed: boolean; reason?: string } {
  const depth = getDepth(parent);
  const replies =
    typeof (parent as any)?.repliesCount === 'number'
      ? (parent as any).repliesCount
      : typeof (parent as any)?.replyCount === 'number'
      ? (parent as any).replyCount
      : 0;

  if (depth >= MAX_REPLY_DEPTH) return { allowed: false, reason: 'Replies are limited to two levels.' };
  if (replies >= MAX_DIRECT_REPLIES) return { allowed: false, reason: `This thread has reached the max of ${MAX_DIRECT_REPLIES} replies.` };
  return { allowed: true };
}

export function assertCanReply(parent: Partial<CommentDoc>) {
  const { allowed, reason } = canReply(parent);
  if (!allowed) throw new Error(reason || 'Reply not allowed.');
}

/* ----------------------------- list ------------------------------------- */

/** Fetch top-level comments (parentId=null) or replies (parentId=commentId).
 *  Returns just the array and attaches auth when available so viewerHasLiked is hydrated.
 */
export async function fetchCommentsForPost(
  postId: string,
  parentId: string | null = null,
  signal?: AbortSignal
): Promise<CommentDoc[]> {
  const qs = new URLSearchParams();
  if (parentId !== null && typeof parentId === 'string') {
    qs.set('parentId', parentId);
  }

  // Build a plain object so we can set Authorization safely.
  const headers: Record<string, string> = {};
  const t = await maybeIdToken();
  if (t) headers.Authorization = `Bearer ${t}`;

  const url = `/api/posts/${postId}/comments${qs.toString() ? `?${qs.toString()}` : ''}`;
  const res = await fetch(url, { method: 'GET', headers, signal });
  if (!res.ok) throw new Error(`Failed to load comments (${res.status})`);

  const json = await parseJson<ApiPaginatedResponse<{ comments: CommentDoc[] }>>(res);
  const rows = assertSuccess(json).comments;

  // Stable ascending sort by whichever time field exists
  rows.sort((a, b) => toMillis(a.timestamp || a.createdAt) - toMillis(b.timestamp || b.createdAt));
  return rows;
}

/** Paginated variant (returns comments + nextCursor). */
export async function fetchCommentsPage(
  postId: string,
  opts: { parentId?: string | null; cursor?: string | null; limit?: number; signal?: AbortSignal } = {}
): Promise<{ comments: CommentDoc[]; nextCursor: string | null }> {
  const { parentId = null, cursor, limit, signal } = opts;

  const qs = new URLSearchParams();
  if (parentId !== null && typeof parentId === 'string') qs.set('parentId', parentId);
  if (cursor) qs.set('cursor', cursor);
  if (typeof limit === 'number') qs.set('limit', String(limit));

  const headers: Record<string, string> = {};
  const t = await maybeIdToken();
  if (t) headers.Authorization = `Bearer ${t}`;

  const url = `/api/posts/${postId}/comments${qs.toString() ? `?${qs.toString()}` : ''}`;
  const res = await fetch(url, { method: 'GET', headers, signal });
  if (!res.ok) throw new Error(`Failed to load comments (${res.status})`);

  const json = await parseJson<ApiPaginatedResponse<{ comments: CommentDoc[]; nextCursor?: string | null }>>(res);
  const data = assertSuccess(json);

  // Keep client-side ordering predictable
  data.comments.sort((a, b) => toMillis(a.timestamp || a.createdAt) - toMillis(b.timestamp || b.createdAt));

  return { comments: data.comments, nextCursor: data.nextCursor ?? null };
}

/* ----------------------------- create ----------------------------------- */

export async function createComment(
  postId: string,
  payload: NewCommentPayload
): Promise<{ id: string }> {
  const idToken = await requireIdToken();

  const res = await fetch(`/api/posts/${postId}/comments`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    let details = '';
    try {
      const ct = res.headers.get('content-type') ?? '';
      details = ct.includes('application/json') ? JSON.stringify(await res.json()) : await res.text();
    } catch {}
    throw new Error(`Failed to create comment (${res.status}) ${details}`);
  }

  const json = await parseJson<ApiResponse<{ id: string }>>(res);
  return assertSuccess(json);
}

export async function createReply(
  postId: string,
  parentId: string,
  text: string,
  replyToUserId?: string | null,
  parentComment?: Partial<CommentDoc> // optional: allows client-side guard before POST
): Promise<{ id: string }> {
  if (parentComment) {
    assertCanReply(parentComment);
  }
  return createComment(postId, { text, parentId, replyToUserId: replyToUserId ?? null });
}

/* ----------------------------- likes ------------------------------------ */

export async function toggleLikeOnComment(
  postId: string,
  commentId: string
): Promise<LikeCommentResponseData> {
  const idToken = await requireIdToken();

  const res = await fetch(`/api/posts/${postId}/comments/${commentId}/like`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}` },
  });

  if (!res.ok) throw new Error(`Failed to like comment (${res.status})`);

  const json = await parseJson<ApiResponse<LikeCommentResponseData>>(res);
  return assertSuccess(json);
}

/* ----------------------------- edit/delete ------------------------------ */

export async function updateComment(postId: string, commentId: string, text: string) {
  const idToken = await requireIdToken();
  const res = await fetch(`/api/posts/${postId}/comments/${commentId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
    body: JSON.stringify({ text }),
  });

  if (!res.ok) {
    let msg = '';
    try {
      const ct = res.headers.get('content-type') ?? '';
      msg = ct.includes('application/json') ? JSON.stringify(await res.json()) : await res.text();
    } catch {}
    throw new Error(`Failed to update comment (${res.status}) ${msg}`);
  }

  return assertSuccess(await parseJson<ApiResponse<{ id: string }>>(res));
}

export async function deleteComment(postId: string, commentId: string) {
  const idToken = await requireIdToken();
  const res = await fetch(`/api/posts/${postId}/comments/${commentId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${idToken}` },
  });

  if (!res.ok) {
    let msg = '';
    try {
      const ct = res.headers.get('content-type') ?? '';
      msg = ct.includes('application/json') ? JSON.stringify(await res.json()) : await res.text();
    } catch {}
    throw new Error(`Failed to delete comment (${res.status}) ${msg}`);
  }

  return assertSuccess(await parseJson<ApiResponse<{ id: string }>>(res));
}
