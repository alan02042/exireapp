// src/types/notification.ts
import type { UserProfile } from './user';

/* ─────────────────────────────────────────
   Cross-environment Timestamp helpers
   ───────────────────────────────────────── */
export type FireTimestamp = { seconds: number; nanoseconds: number };
export type SerializedTimestamp = { _seconds: number; _nanoseconds: number };
export type FirestoreTimestamp =
  | import('firebase-admin/firestore').Timestamp
  | import('firebase/firestore').Timestamp;

export type MaybeTime =
  | Date
  | FirestoreTimestamp
  | FireTimestamp
  | SerializedTimestamp
  | { toDate: () => Date }
  | null;

/* ─────────────────────────────────────────
   Types
   Canonical values stored today:
   - 'post_like'
   - 'comment_like'
   - 'comment'        (top-level comment on a post)
   - 'comment_reply'  (reply to a comment)
   Legacy aliases accepted on write and canonicalized:
   - 'like'         -> 'post_like'
   - 'post_comment' -> 'comment'
   ───────────────────────────────────────── */
export type NotificationType =
  | 'join_request'
  | 'join_request_accepted'
  | 'post_like'
  | 'comment_like'
  | 'comment'
  | 'comment_reply'
  | 'like'          // legacy alias -> canonicalized to 'post_like'
  | 'post_comment'  // legacy alias -> canonicalized to 'comment'
  | 'event_reminder';

// Minimal denormalized actor snapshot
export type MinimalActor = Pick<
  UserProfile,
  'uid' | 'name' | 'handle' | 'avatarUrl' | 'photoURL'
>;

/**
 * Canonical Firestore schema (without the doc id).
 * Matches server writes + client reads + security rules.
 *
 * NOTE: Canonical owner field is `ownerId` to align with:
 *   - Firestore rules (notifications CG rule)
 *   - Client queries (where('ownerId','==', uid))
 */
export interface NotificationDoc {
  // Who receives this notification (canonical)
  ownerId: string;

  // What happened (canonicalized by the server)
  type: NotificationType;

  // Canonical text and deep link the UI can rely on
  message: string;           // short, user-facing message
  link: string | null;       // nullable canonical deep link

  // Who did it (canonical)
  actorId: string;
  fromUser: MinimalActor;    // denormalized actor for fast rendering

  // Target resources (optional depending on type)
  postId?: string | null;
  eventId?: string | null;
  commentId?: string | null;

  // Optional display strings (legacy / extra presentation)
  title?: string | null;     // legacy mirror; UI may still show it
  body?: string | null;      // legacy mirror

  // Legacy mirrors / compatibility fields (kept during migration)
  /** @deprecated — use `ownerId` */
  userId?: string;
  /** @deprecated — use `ownerId` */
  recipientId?: string;
  /** @deprecated — use `fromUser` */
  actor?: MinimalActor;
  /** @deprecated — use `fromUser.name` */
  actorName?: string | null;
  /** @deprecated — use `fromUser.avatarUrl` */
  actorAvatarUrl?: string | null;
  /** @deprecated — use canonical `link` */
  targetUrl?: string | null;

  // Read state (canonical is readAt; boolean mirrors allowed)
  readAt?: MaybeTime | null; // canonical: presence/non-null means read
  /** @deprecated — mirror of read state for back-compat */
  isRead?: boolean;

  // Timestamps
  createdAt: MaybeTime;         // server timestamp
  updatedAt?: MaybeTime | null; // server-maintained
}

/**
 * Hydrated model for UI with the Firestore doc id and conveniences.
 * Tolerates legacy fields but prefers canonical ones.
 */
export interface AppNotification extends NotificationDoc {
  id: string;
  isRead?: boolean;
  refPath?: string;
}
