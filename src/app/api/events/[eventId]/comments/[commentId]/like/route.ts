// src/app/api/events/[eventId]/comments/[commentId]/like/route.ts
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

export async function POST(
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
    if (!eventId || !commentId) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Event ID and comment ID are required.' },
        { status: 400, headers: cacheOff() }
      );
    }

    const commentRef = adminDb.collection(EVENTS).doc(eventId).collection(SUB).doc(commentId);

    let liked = false;
    let likesCount = 0;

    await adminDb.runTransaction(async (tx) => {
      // READS first
      const snap = await tx.get(commentRef);
      if (!snap.exists) {
        const err: any = new Error('Not found');
        err.code = 404;
        throw err;
      }
      const data = snap.data() as any;
      const preCount = Math.max(0, Number(data?.likesCount ?? data?.likeCount ?? 0));

      const likeRef = commentRef.collection('likes').doc(uid);
      const likeSnap = await tx.get(likeRef);

      // WRITES after reads
      if (likeSnap.exists) {
        // Unlike
        liked = false;
        likesCount = Math.max(0, preCount - 1);
        tx.delete(likeRef);
        tx.set(
          commentRef,
          {
            likesCount: FieldValue.increment(-1),
            likeCount: FieldValue.increment(-1), // legacy mirror for consistency
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      } else {
        // Like
        liked = true;
        likesCount = preCount + 1;
        tx.set(likeRef, { uid, createdAt: FieldValue.serverTimestamp() });
        tx.set(
          commentRef,
          {
            likesCount: FieldValue.increment(1),
            likeCount: FieldValue.increment(1), // legacy mirror for consistency
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }
    });

    return NextResponse.json<Api<{ liked: boolean; viewerHasLiked: boolean; likesCount: number }>>(
      { success: true, data: { liked, viewerHasLiked: liked, likesCount } },
      { status: 200, headers: cacheOff() }
    );
  } catch (e: any) {
    if (e?.code === 404) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Not found' },
        { status: 404, headers: cacheOff() }
      );
    }
    if (e?.code === 'auth/invalid-id-token' || e?.code === 'auth/argument-error') {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Unauthorized' },
        { status: 401, headers: cacheOff() }
      );
    }

    // eslint-disable-next-line no-console
    console.error('[event-comment-like.POST]', e);
    const msg =
      process.env.NODE_ENV === 'production' ? 'Server error' : String(e?.message || 'Server error');
    return NextResponse.json<Api<never>>(
      { success: false, message: msg },
      { status: 500, headers: cacheOff() }
    );
  }
}
