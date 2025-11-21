// src/app/api/events/[eventId]/delete/route.ts
import { NextResponse, type NextRequest } from 'next/server';
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import type { DocumentReference } from 'firebase-admin/firestore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const EVENTS_COLLECTION = 'events';
const COMMENTS_SUBCOLLECTION = 'comments';
const LIKES_SUBCOLLECTION = 'likes';
const NOTIFICATIONS_COLLECTION = 'notifications'; // optional cleanup
const BATCH_SIZE = 400;

type Api<T> = { success: true; data: T; message?: string } | { success: false; message: string };

function cacheOff() {
  return { 'Cache-Control': 'no-store' as const, Vary: 'Authorization' as const };
}

function bearerFrom(req: NextRequest): string | null {
  const auth = req.headers.get('authorization') || '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  return m ? m[1] : null;
}

/** Chunked delete for a subcollection (≤500 writes/batch). */
async function deleteSubcollection(
  adminDb: FirebaseFirestore.Firestore,
  parentRef: DocumentReference,
  sub: string
) {
  const colRef = parentRef.collection(sub);
  while (true) {
    const snap = await colRef.orderBy('__name__').limit(BATCH_SIZE).get();
    if (snap.empty) break;

    const batch = adminDb.batch();
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();

    if (snap.size < BATCH_SIZE) break;
  }
}

/** Delete all nested comments under an event, including each comment's likes. */
async function deleteCommentsUnderEvent(
  adminDb: FirebaseFirestore.Firestore,
  eventRef: DocumentReference
) {
  const colRef = eventRef.collection(COMMENTS_SUBCOLLECTION);
  while (true) {
    const snap = await colRef.orderBy('__name__').limit(BATCH_SIZE).get();
    if (snap.empty) break;

    const batch = adminDb.batch();
    // delete comment likes first (best-effort), then the comment doc
    await Promise.all(
      snap.docs.map(async (d) => {
        await deleteSubcollection(adminDb, d.ref, LIKES_SUBCOLLECTION).catch(() => {});
        batch.delete(d.ref);
      })
    );
    await batch.commit();

    if (snap.size < BATCH_SIZE) break;
  }
}

/** Optional: delete top-level notifications referencing this event. */
async function deleteNotificationsByEventId(
  adminDb: FirebaseFirestore.Firestore,
  eventId: string
) {
  while (true) {
    const snap = await adminDb
      .collection(NOTIFICATIONS_COLLECTION)
      .where('eventId', '==', eventId)
      .limit(BATCH_SIZE)
      .get();

    if (snap.empty) break;

    const batch = adminDb.batch();
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();

    if (snap.size < BATCH_SIZE) break;
  }
}

/**
 * DELETE: Hard-delete an event and its associated nested data.
 * Requires the caller to be the event owner/organizer.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: { eventId: string } }
) {
  const eventId = params?.eventId;
  if (!eventId) {
    return NextResponse.json(
      { success: false, message: 'Event ID is required.' } as Api<never>,
      { status: 400, headers: cacheOff() }
    );
  }

  try {
    await ensureAdminReady();
    const { adminAuth, adminDb } = getFirebaseAdmin();

    // 1) Auth
    const token = bearerFrom(request);
    if (!token) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized' } as Api<never>,
        { status: 401, headers: cacheOff() }
      );
    }
    const decoded = await adminAuth.verifyIdToken(token, true).catch((e) => {
      // Normalize common auth errors → 401
      const code = (e && (e as any).code) || '';
      if (code === 'auth/invalid-id-token' || code === 'auth/argument-error') return null;
      throw e;
    });
    if (!decoded?.uid) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized' } as Api<never>,
        { status: 401, headers: cacheOff() }
      );
    }
    const uid = decoded.uid;

    // 2) Load event
    const eventRef = adminDb.collection(EVENTS_COLLECTION).doc(eventId);
    const snap = await eventRef.get();
    if (!snap.exists) {
      return NextResponse.json(
        { success: false, message: 'Event not found.' } as Api<never>,
        { status: 404, headers: cacheOff() }
      );
    }

    const event = snap.data() as any;

    // 3) Ownership check (tolerate various shapes)
    const ownerId =
      event?.organizerId ??
      event?.authorId ??
      event?.createdBy ??
      event?.ownerId ??
      event?.organizer?.uid ??
      null;

    if (!ownerId || ownerId !== uid) {
      return NextResponse.json(
        { success: false, message: 'Forbidden' } as Api<never>,
        { status: 403, headers: cacheOff() }
      );
    }

    // 4) Delete nested comments (+ each comment's likes)
    await deleteCommentsUnderEvent(adminDb, eventRef);

    // 5) Delete likes directly under the event
    await deleteSubcollection(adminDb, eventRef, LIKES_SUBCOLLECTION).catch(() => {});

    // 6) Optional: notifications cleanup for this event
    await deleteNotificationsByEventId(adminDb, eventId).catch(() => {});

    // 7) Finally delete the event
    await eventRef.delete();

    return NextResponse.json(
      {
        success: true,
        data: null,
        message: 'Event and associated data deleted.',
      } as Api<null>,
      { status: 200, headers: cacheOff() }
    );
    
  } catch (error: any) {
    // eslint-disable-next-line no-console
    console.error(`[/api/events/${params?.eventId}/delete] error`, error?.stack || error);
    const msg =
      process.env.NODE_ENV === 'production'
        ? 'An internal server error occurred while deleting the event.'
        : String(error?.message || 'An internal server error occurred while deleting the event.');
    return NextResponse.json(
      { success: false, message: msg } as Api<never>,
      { status: 500, headers: cacheOff() }
    );
  }
}
