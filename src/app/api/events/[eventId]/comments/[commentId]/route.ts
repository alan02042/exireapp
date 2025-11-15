// src/app/api/events/[eventId]/comments/[commentId]/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const EVENTS = 'events';
const SUB = 'comments';

type Api<T> = { success: true; data: T } | { success: false; message: string };

function cacheOff() {
  return { 'Cache-Control': 'no-store' as const, Vary: 'Authorization' as const };
}

function bearer(req: NextRequest): string | null {
  const a = req.headers.get('authorization') || '';
  return a.startsWith('Bearer ') ? a.slice(7) : null;
}

async function deleteSubcollection(
  adminDb: FirebaseFirestore.Firestore,
  parentRef: FirebaseFirestore.DocumentReference,
  sub: string,
  page = 400
) {
  const col = parentRef.collection(sub);
  while (true) {
    const snap = await col.orderBy('__name__').limit(page).get();
    if (snap.empty) break;
    const batch = adminDb.batch();
    for (const d of snap.docs) batch.delete(d.ref);
    await batch.commit();
    if (snap.size < page) break;
  }
}

// ─────────────────────────────────────────────
// PATCH (edit)
// ─────────────────────────────────────────────
export async function PATCH(
  req: NextRequest,
  { params }: { params: { eventId: string; commentId: string } }
) {
  try {
    await ensureAdminReady();
    const { adminAuth, adminDb } = getFirebaseAdmin();

    const token = bearer(req);
    if (!token) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Unauthorized' },
        { status: 401, headers: cacheOff() }
      );
    }
    const { uid } = await adminAuth.verifyIdToken(token, true);

    const { eventId, commentId } = params;
    const body = await req.json().catch(() => ({}));
    const text = (typeof body?.text === 'string' ? body.text : '').trim();
    if (!text) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Text is required' },
        { status: 400, headers: cacheOff() }
      );
    }

    // Best-effort moderation BEFORE we write
    try {
      const { moderateText } = await import('@/services/content-service');
      await moderateText(text);
    } catch {
      // ignore moderation failures; they’re logged inside the service
    }

    const commentRef = adminDb
      .collection(EVENTS)
      .doc(eventId)
      .collection(SUB)
      .doc(commentId);
    const snap = await commentRef.get();
    if (!snap.exists) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Not found' },
        { status: 404, headers: cacheOff() }
      );
    }
    const data = snap.data() as any;
    const authorId = data?.authorId ?? data?.author?.uid ?? null;
    if (authorId !== uid) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Forbidden' },
        { status: 403, headers: cacheOff() }
      );
    }

    await commentRef.update({ text, updatedAt: FieldValue.serverTimestamp() });
    return NextResponse.json<Api<{ id: string }>>(
      { success: true, data: { id: commentId } },
      { status: 200, headers: cacheOff() }
    );
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[event-comments.PATCH]', e);
    return NextResponse.json<Api<never>>(
      { success: false, message: 'Failed to update comment' },
      { status: 500, headers: cacheOff() }
    );
  }
}

// ─────────────────────────────────────────────
// DELETE
// ─────────────────────────────────────────────
export async function DELETE(
  req: NextRequest,
  { params }: { params: { eventId: string; commentId: string } }
) {
  const { eventId, commentId } = params;
  try {
    await ensureAdminReady();
    const { adminAuth, adminDb } = getFirebaseAdmin();

    const token = bearer(req);
    if (!token) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Unauthorized' },
        { status: 401, headers: cacheOff() }
      );
    }
    const { uid } = await adminAuth.verifyIdToken(token, true);

    const eventRef = adminDb.collection(EVENTS).doc(eventId);
    const commentRef = eventRef.collection(SUB).doc(commentId);

    // Values captured during the transaction to use afterward
    let parentId: string | null = null;
    let replyCount = 0;

    // IMPORTANT: all reads happen before any writes inside the transaction.
    await adminDb.runTransaction(async (tx) => {
      const eventSnap = await tx.get(eventRef);
      const commentSnap = await tx.get(commentRef);
      if (!eventSnap.exists) throw Object.assign(new Error('not-found'), { code: 404 });
      if (!commentSnap.exists) throw Object.assign(new Error('not-found'), { code: 404 });

      const data = commentSnap.data() as any;

      // Authz
      const authorId = data?.authorId ?? data?.author?.uid ?? null;
      const wasDeleted = data?.deleted === true;
      if (authorId !== uid) throw Object.assign(new Error('forbidden'), { code: 403 });

      parentId = data?.parentId ?? null;
      replyCount = Math.max(0, Number(data?.replyCount ?? data?.repliesCount ?? 0));

      // ---- WRITES start here (after all reads) ----

      // If top-level (no parent), decrement event.commentsCount (once)
      if (!wasDeleted && !parentId) {
        tx.set(
          eventRef,
          { commentsCount: FieldValue.increment(-1), updatedAt: FieldValue.serverTimestamp() },
          { merge: true }
        );
      }

      // If reply, decrement parent repliesCount
      if (!wasDeleted && parentId) {
        const parentRef = eventRef.collection(SUB).doc(parentId);
        const parentSnap = await tx.get(parentRef);
        if (parentSnap.exists) {
          tx.set(
            parentRef,
            { repliesCount: FieldValue.increment(-1), updatedAt: FieldValue.serverTimestamp() },
            { merge: true }
          );
        }
      }

      // Delete the comment itself
      tx.delete(commentRef);
    });

    // Cleanup outside the transaction (best effort)

    // likes under the deleted comment
    await deleteSubcollection(adminDb, commentRef, 'likes').catch(() => {});

    // if top-level with replies, remove replies (and their likes)
    if (replyCount > 0) {
      const col = eventRef.collection(SUB);
      while (true) {
        const snap = await col.where('parentId', '==', commentId).limit(400).get(); // no orderBy
        if (snap.empty) break;
        const batch = adminDb.batch();
        for (const d of snap.docs) {
          await deleteSubcollection(adminDb, d.ref, 'likes').catch(() => {});
          batch.delete(d.ref);
        }
        await batch.commit();
        if (snap.size < 400) break;
      }
    }

    return NextResponse.json<Api<{ id: string }>>(
      { success: true, data: { id: commentId } },
      { status: 200, headers: cacheOff() }
    );
  } catch (e: any) {
    if (e?.code === 403) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Forbidden' },
        { status: 403, headers: cacheOff() }
      );
    }
    if (e?.code === 404) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Not found' },
        { status: 404, headers: cacheOff() }
      );
    }

    const message =
      process.env.NODE_ENV === 'production'
        ? 'Internal error deleting comment'
        : String(e?.message || 'Internal error deleting comment');
    // eslint-disable-next-line no-console
    console.error('[event-comments.DELETE]', e);
    return NextResponse.json<Api<never>>(
      { success: false, message },
      { status: 500, headers: cacheOff() }
    );
  }
}
