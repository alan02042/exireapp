// src/types/comment.ts
import type { MinimalAuthor, MaybeTime } from './post';

/** Threading caps (used by UI/API callers) */
export const MAX_REPLY_DEPTH = 2 as const;       // 0=comment, 1=reply, 2=reply-of-reply
export const MAX_DIRECT_REPLIES = 50 as const;   // per parent

/** Shape stored in Firestore (no doc id). */
export interface CommentDocData {
  // Relations
  postId: string;

  // Author identity (SSOT) + optional denorm for fast UI
  authorId: string;
  author?: MinimalAuthor;

  // Content
  text: string;

  // Threading
  /** null/undefined = top-level, otherwise parent comment id */
  parentId?: string | null;
  /** id of the top-level ancestor for this thread (null on depth=0) */
  rootId?: string | null;
  /** 0 = top-level, 1 = reply, 2 = reply-of-reply (MAX) */
  depth: 0 | 1 | 2;
  /** who the reply is directed to (usually parent author) */
  replyToUserId?: string | null;

  // Timestamps (canonical)
  createdAt: MaybeTime;
  updatedAt?: MaybeTime;

  // Legacy tolerance (older exports)
  /** @deprecated: use createdAt */
  timestamp?: MaybeTime | null;

  // Aggregates
  likesCount: number;     // ✅ canonical name
  /** Direct children count (used for “View more replies”) */
  repliesCount: number;

  /** @deprecated: use repliesCount */
  replyCount?: number;

  // Moderation / lifecycle
  deleted?: boolean;
  deletedAt?: MaybeTime | null;
}

/** Hydrated model for UI with the Firestore doc id and conveniences. */
export interface CommentDoc extends CommentDocData {
  id: string;

  // UI-only conveniences (not stored on the doc)
  viewerHasLiked?: boolean;
  /** Optional pre-hydrated replies if you fetch threads */
  replies?: CommentDoc[];
}

/** Payload sent from the UI when creating a comment. */
export type NewCommentPayload = {
  text: string;
  parentId?: string | null;
  replyToUserId?: string | null;
};
