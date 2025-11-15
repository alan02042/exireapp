// src/types/post.ts
import type { UserProfile } from './user';
import type { CommentDoc } from './comment';

export type FireTimestamp = { seconds: number; nanoseconds: number };
export type SerializedTimestamp = { _seconds: number; _nanoseconds: number };

// Cross-environment Firestore Timestamp (Admin or Web)
export type FirestoreTimestamp =
  | import('firebase-admin/firestore').Timestamp
  | import('firebase/firestore').Timestamp;

/**
 * A timestamp that could be:
 * - a JS Date
 * - a Firestore Timestamp (admin or web)
 * - a plain {seconds,nanoseconds}
 * - a serialized {_seconds,_nanoseconds}
 * - an object with toDate()
 * - or null (e.g., serverTimestamp pending on first snapshot)
 */
export type MaybeTime =
  | Date
  | FirestoreTimestamp
  | FireTimestamp
  | SerializedTimestamp
  | { toDate: () => Date }
  | null;

// Minimal denormalized author payload stored on the post doc
export type MinimalAuthor = Pick<
  UserProfile,
  'uid' | 'name' | 'handle' | 'avatarUrl' | 'photoURL'
>;

/**
 * Shape stored in Firestore (excluding the doc id).
 * Use this for reads/writes to the database.
 */
export interface PostDoc {
  // Author identity (UID) — single source of truth
  authorId: string;

  // Denormalized author snapshot for fast rendering
  author: MinimalAuthor;

  // Content & media
  content: string;
  imageUrl?: string | null;
  videoUrl?: string | null;
  linkUrl?: string | null;

  // Optional geo/text location
  location?: string | null;

  // Categorization
  tags?: string[];
  wallSlug?: string | null;

  // Timestamps
  createdAt: MaybeTime;
  updatedAt?: MaybeTime;

  // Aggregates (ID-first model)
  likesCount: number;       // ✅ canonical likes counter
  commentsCount: number;    // ✅ canonical comments counter
}

/**
 * Hydrated model for the UI with the Firestore doc id and optional extras.
 * Use this in components/services after fetching.
 */
export interface Post extends PostDoc {
  id: string;

  // UI-only conveniences (not stored on the post doc)
  viewerHasLiked?: boolean;
  comments?: CommentDoc[];
}
