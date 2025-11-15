// src/services/notification-realtime.ts
import {
  collection, onSnapshot, orderBy, query, limit as qLimit, where, getDocs,
  getFirestore, doc, updateDoc, writeBatch, Timestamp, serverTimestamp,
  type QuerySnapshot, type DocumentData, type FirestoreError, type Query,
} from 'firebase/firestore';
import { app } from '@/lib/firebase';
import type { AppNotification } from '@/types/notification';

type Callbacks = {
  onData: (rows: AppNotification[]) => void;
  onError?: (err: unknown, debug: Record<string, any>) => void;
  limit?: number;
};

function isInvalidId(id: string | null | undefined): boolean {
  return !id || id === 'guest' || id === 'undefined' || id === 'null';
}

/** ✅ Path-scoped listener: only /users/{uid}/notifications */
export function listenNotifications(
  userId: string,
  { onData, onError, limit = 25 }: Callbacks
): () => void {
  const db = getFirestore(app);

  if (isInvalidId(userId)) {
    console.warn('[notifications] skip listen — invalid userId:', userId);
    return () => {};
  }

  const effectiveLimit = Math.min(Math.max(limit ?? 25, 1), 100);
  const debug = {
    scope: 'path-scoped',
    path: `users/${userId}/notifications`,
    where: 'ownerId == userId',
    orderBy: 'createdAt desc',
    limit: effectiveLimit,
    userId,
  };

  const qRef = query(
    collection(db, 'users', userId, 'notifications'),
    where('ownerId', '==', userId),
    orderBy('createdAt', 'desc'),
    qLimit(effectiveLimit)
  );

  return onSnapshot(
    qRef,
    (snap: QuerySnapshot<DocumentData>) => {
      const rows: AppNotification[] = snap.docs.map((d) => {
        const data = d.data() as any;
        const createdAt = data?.createdAt instanceof Timestamp ? data.createdAt : null;
        const readAt = data?.readAt instanceof Timestamp ? data.readAt : null;
        return { id: d.id, ...data, createdAt, readAt, refPath: d.ref.path } as AppNotification;
      });
      onData(rows);
    },
    (err: FirestoreError) => {
      console.error('[notifications] onSnapshot error:', err, debug);
      onError?.(err, debug);
    }
  );
}

/** Mark one by path (works regardless of ancestor). */
export async function markNotificationAsReadByRefPath(refPath: string): Promise<void> {
  if (!refPath) return;
  const db = getFirestore(app);
  await updateDoc(doc(db, refPath), {
    isRead: true,
    readAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

/** Back-compat: canonical user path. */
export async function markNotificationAsRead(userId: string, notificationId: string): Promise<void> {
  if (isInvalidId(userId) || !notificationId) return;
  const db = getFirestore(app);
  await updateDoc(doc(db, 'users', userId, 'notifications', notificationId), {
    isRead: true,
    readAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

/** Mark ALL as read for this user (path-scoped). */
export async function markAllNotificationsAsRead(userId: string): Promise<void> {
  if (isInvalidId(userId)) return;
  const db = getFirestore(app);

  const qBool: Query<DocumentData> = query(
    collection(db, 'users', userId, 'notifications'),
    where('ownerId', '==', userId),
    where('isRead', '==', false)
  );
  const snapBool = await getDocs(qBool);

  const qNull: Query<DocumentData> = query(
    collection(db, 'users', userId, 'notifications'),
    where('ownerId', '==', userId),
    where('readAt', '==', null as any)
  );
  const snapNull = await getDocs(qNull);

  const targets = new Map<string, DocumentData>();
  snapBool.forEach((d) => targets.set(d.ref.path, d));
  snapNull.forEach((d) => targets.set(d.ref.path, d));
  if (targets.size === 0) return;

  const CHUNK = 500;
  const docs = Array.from(targets.values()) as any[];
  for (let i = 0; i < docs.length; i += CHUNK) {
    const batch = writeBatch(db);
    docs.slice(i, i + CHUNK).forEach((docSnap: any) => {
      batch.update(docSnap.ref, {
        isRead: true,
        readAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  }
}
