import type { FirestoreDataConverter, QueryDocumentSnapshot } from 'firebase/firestore';
import type { AppNotification } from '@/types/notification';

export const notificationConverter: FirestoreDataConverter<AppNotification> = {
  toFirestore() {
    throw new Error('Writes not supported from client here');
  },
  fromFirestore(snap: QueryDocumentSnapshot): AppNotification {
    const x = snap.data() as any;

    // Canonical owner + legacy mirrors
    const ownerId = String(x.ownerId ?? x.userId ?? x.recipientId ?? '');

    // Required canonical fields (with safe fallbacks)
    const type = (x.type ?? 'comment') as AppNotification['type'];
    const message = String(x.message ?? x.title ?? 'Notification');
    const link =
      (x.link as string | null) ??
      (x.targetUrl as string | null) ??
      (x.postId ? `/posts/${x.postId}` : null);

    // Build a minimal actor snapshot (fill required strings)
    const actorIdStr =
      typeof x.actorId === 'string'
        ? x.actorId
        : typeof x.fromUser?.uid === 'string'
        ? x.fromUser.uid
        : typeof x.actor?.uid === 'string'
        ? x.actor.uid
        : '';

    const fromUser = {
      uid: actorIdStr,
      name:
        (x.fromUser?.name as string | undefined) ??
        (x.actor?.name as string | undefined) ??
        (x.actorName as string | undefined) ??
        '',
      handle:
        (x.fromUser?.handle as string | undefined) ??
        (x.actor?.handle as string | undefined) ??
        '',
      avatarUrl:
        (x.fromUser?.avatarUrl as string | null | undefined) ??
        (x.actor?.avatarUrl as string | null | undefined) ??
        (x.actorAvatarUrl as string | null | undefined) ??
        null,
      photoURL:
        (x.fromUser?.photoURL as string | null | undefined) ??
        (x.actor?.photoURL as string | null | undefined) ??
        null,
    };

    return {
      id: snap.id,

      // Canonical owner (aligns with rules/queries)
      ownerId,

      // Canonical content
      type,
      message,
      link,

      // Actor
      actorId: actorIdStr,
      fromUser,

      // Targets (optional)
      postId: x.postId ?? undefined,
      eventId: x.eventId ?? undefined,
      commentId: x.commentId ?? undefined,

      // Optional display mirrors
      title: x.title ?? undefined,
      body: x.body ?? undefined,

      // Legacy mirrors (kept if present)
      userId: typeof x.userId === 'string' ? x.userId : undefined,
      recipientId: typeof x.recipientId === 'string' ? x.recipientId : undefined,
      actor: x.actor ?? undefined,
      actorName: x.actorName ?? undefined,
      actorAvatarUrl: x.actorAvatarUrl ?? undefined,
      targetUrl: x.targetUrl ?? undefined,

      // Read state + timestamps
      isRead: Boolean(x.isRead),
      readAt: x.readAt ?? null,
      createdAt: x.createdAt ?? null,
      updatedAt: x.updatedAt ?? null,

      // Convenience for mark-by-path
      refPath: snap.ref.path,
    };
  },
};
