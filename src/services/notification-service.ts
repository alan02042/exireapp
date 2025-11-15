// src/services/notification-service.ts
'use server';

import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import type { NotificationType, MinimalActor } from '@/types/notification';
import type { UserProfile } from '@/types/user';

const USERS_COLLECTION = 'users';
const USER_NOTIFS_SUBCOL = 'notifications'; // canonical subcollection

const TITLE_MAX = 120;
const BODY_MAX = 500;

/* ─────────────────────────────────────────
 * canonicalization of legacy aliases
 * ───────────────────────────────────────── */

// The canonical subset that maps to your UI/types
type CanonicalType = 'post_like' | 'comment_like' | 'comment' | 'comment_reply';

const CANON_MAP: Record<
  'like' | 'post_like' | 'comment_like' | 'post_comment' | 'comment' | 'reply' | 'comment_reply',
  CanonicalType
> = {
  like: 'post_like',
  post_like: 'post_like',
  comment_like: 'comment_like',
  post_comment: 'comment',
  comment: 'comment',
  reply: 'comment_reply',
  comment_reply: 'comment_reply',
};

// Type guard: narrows arbitrary strings to CANON_MAP keys
function isAliasKey(x: string): x is keyof typeof CANON_MAP {
  return x in CANON_MAP;
}

// Accept NotificationType or an alias; always return a NotificationType
function canonicalizeType(t: NotificationType | keyof typeof CANON_MAP): NotificationType {
  if (isAliasKey(t as string)) {
    return CANON_MAP[t as keyof typeof CANON_MAP];
  }
  return t as NotificationType;
}

/* ─────────────────────────────────────────
 * helpers
 * ───────────────────────────────────────── */
const safeString = (v?: string | null) => (typeof v === 'string' ? v : '');
const normalizeHandle = (h?: string | null) => safeString(h).replace(/^@+/, '').trim();

function clampStr(v: unknown, max: number) {
  return typeof v === 'string' ? v.trim().slice(0, max) : undefined;
}

async function loadMinimalActor(actorId: string): Promise<MinimalActor> {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  const snap = await adminDb.collection(USERS_COLLECTION).doc(actorId).get();
  const u = (snap.exists ? (snap.data() as UserProfile) : undefined) as UserProfile | undefined;
  return {
    uid: actorId,
    name: safeString(u?.name),
    handle: normalizeHandle(u?.handle),
    avatarUrl: u?.avatarUrl ?? u?.photoURL ?? null,
    photoURL: u?.photoURL ?? null,
  };
}

/** Build a canonical deep link if none provided. */
function computeLink(opts: { targetUrl?: string | null; postId?: string; eventId?: string }) {
  if (opts.targetUrl) return opts.targetUrl;
  if (opts.postId) return `/posts/${opts.postId}`;
  if (opts.eventId) return `/groups/${opts.eventId}`; // neutral; callers can pass targetUrl for squads/ventures
  return undefined;
}

/* ─────────────────────────────────────────
 * types
 * ───────────────────────────────────────── */
export type NotificationWrite = {
  recipientId: string; // UID (who gets notified) — also user doc id
  type: NotificationType; // 'post_like' | 'comment' | 'comment_reply' | ...
  actorId: string; // UID (who did the action)
  actor?: MinimalActor;
  actorName?: string | null;
  actorAvatarUrl?: string | null;

  /** Targets (either can be present; at least one must be) */
  postId?: string;
  eventId?: string;

  /** Optional comment thread context */
  commentId?: string | null;

  /** Presentation */
  title: string;
  body?: string;

  /** Optional deep link (canonical field will be `link`) */
  targetUrl?: string | null;
};

/* ─────────────────────────────────────────
 * create
 * ───────────────────────────────────────── */
/**
 * Create a notification (Admin SDK bypasses Firestore rules).
 * Path: /users/{recipientId}/notifications/{autoId}
 *
 * - No-ops when actorId === recipientId (avoid self-notify).
 * - Trims & clamps title/body lengths.
 * - Writes canonical fields required by your UI/rules:
 *   ownerId, userId (legacy), type, message, link, isRead=false, readAt=null, createdAt.
 * - Uses `fromUser` as canonical actor object (keeps legacy mirrors).
 */
export async function createNotification(input: NotificationWrite): Promise<string> {
  const { recipientId, actorId, postId, eventId, commentId } = input;

  // Avoid self-notifications and malformed payloads
  if (!recipientId || !actorId || recipientId === actorId) return 'noop-self';

  // Require at least one target context (post or event) or a targetUrl
  if (!postId && !eventId && !input.targetUrl) {
    throw new Error('Invalid notification payload: missing context (postId/eventId/targetUrl).');
  }

  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  const type = canonicalizeType(input.type);

  // clamp strings
  const titleClamped = clampStr(input.title, TITLE_MAX) ?? '';
  const bodyClamped = clampStr(input.body, BODY_MAX);

  // Canonical message (rules & UI can rely on this)
  const message = bodyClamped ?? titleClamped;

  // Canonical link
  const link = computeLink({ targetUrl: input.targetUrl ?? undefined, postId, eventId });

  // Build actor snapshot (prefer provided actor; else hydrate from users)
  let fromUser: MinimalActor | null = input.actor ?? null;
  if (!fromUser) {
    fromUser = await loadMinimalActor(actorId);
  }

  // Legacy mirrors for older UI (ok to remove once fully migrated)
  const actorNameLegacy = fromUser?.name || clampStr(input.actorName, 100) || null;
  const actorAvatarLegacy = fromUser?.avatarUrl ?? input.actorAvatarUrl ?? null;

  const ref = adminDb
    .collection(USERS_COLLECTION)
    .doc(recipientId)
    .collection(USER_NOTIFS_SUBCOL)
    .doc();

  await ref.set({
    // Canonical required by rules + UI
    ownerId: recipientId, // NEW: required by Option B rules (collection group)
    userId: recipientId, // legacy mirror; safe to keep for older code
    type,
    message, // canonical text
    link: link ?? null, // canonical deep link (nullable)

    // who did it
    actorId,
    fromUser, // canonical denorm actor

    // mirrors for legacy code (safe to delete later)
    title: titleClamped,
    ...(bodyClamped ? { body: bodyClamped } : {}),
    ...(input.targetUrl ? { targetUrl: input.targetUrl } : {}),
    actorName: actorNameLegacy,
    actorAvatarUrl: actorAvatarLegacy,
    actor: fromUser, // mirror

    // target resources (conditionally included)
    ...(postId ? { postId } : {}),
    ...(eventId ? { eventId } : {}),
    commentId: commentId ?? null,

    // read state
    isRead: false, // legacy mirror
    readAt: null, // canonical unread

    // timestamps
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  return ref.id;
}

/* (rest of file unchanged: markNotificationRead, markAllNotificationsRead, backfill helpers, etc.) */

// --- backfill: ensure fromUser/ownerId/userId/link/message on existing docs
export async function backfillNotificationActors(
  limit = 1000,
  removeLegacyMirrors = false
): Promise<{ scanned: number; updated: number }> {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  const q = adminDb
    .collectionGroup('notifications')
    .orderBy('createdAt', 'desc')
    .limit(Math.max(1, Math.min(limit, 2000)));

  const snap = await q.get();
  const cache = new Map<string, MinimalActor>();
  let updated = 0;

  const CHUNK = 400;
  const docs = snap.docs;

  for (let i = 0; i < docs.length; i += CHUNK) {
    const slice = docs.slice(i, i + CHUNK);
    const batch = adminDb.batch();
    let wrote = 0;

    for (const d of slice) {
      const data = d.data() as any;

      const parentUserId = d.ref.parent.parent?.id ?? null;
      const actorId: string | undefined = data?.actorId;
      const hasFromUser = !!data?.fromUser;

      const titleClamped =
        typeof data?.title === 'string' ? data.title.trim().slice(0, TITLE_MAX) : undefined;
      const bodyClamped =
        typeof data?.body === 'string' ? data.body.trim().slice(0, BODY_MAX) : undefined;
      const message = data?.message ?? bodyClamped ?? titleClamped ?? 'Notification';

      const link =
        data?.link ??
        (data?.targetUrl
          ? data.targetUrl
          : data?.postId
          ? `/posts/${data.postId}`
          : data?.eventId
          ? `/groups/${data.eventId}`
          : null);

      const patch: any = {};
      let needsUpdate = false;

      if (!data?.ownerId && parentUserId) {
        patch.ownerId = parentUserId;
        needsUpdate = true;
      }
      if (!data?.userId && parentUserId) {
        patch.userId = parentUserId;
        needsUpdate = true;
      }

      if (!data?.message) {
        patch.message = message;
        needsUpdate = true;
      }
      if (!data?.link && link) {
        patch.link = link;
        needsUpdate = true;
      }

      if (!hasFromUser && actorId) {
        let actor = cache.get(actorId);
        if (!actor) {
          actor = await loadMinimalActor(actorId);
          cache.set(actorId, actor);
        }
        patch.fromUser = actor;
        patch.actor = actor; // mirror
        needsUpdate = true;
      }

      if (removeLegacyMirrors) {
        patch.actorName = FieldValue.delete();
        patch.actorAvatarUrl = FieldValue.delete();
      }

      if (needsUpdate) {
        patch.updatedAt = FieldValue.serverTimestamp();
        batch.update(d.ref, patch);
        updated++;
        wrote++;
      }
    }

    if (wrote > 0) await batch.commit();
  }

  return { scanned: docs.length, updated };
}
