// src/app/api/posts/[postId]/comments/[commentId]/like/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const POSTS = 'posts';
const SUB = 'comments';
const noStore = { 'Cache-Control': 'no-store' as const };

type Api<T> = { success: true; data: T } | { success: false; message: string };

function bearer(req: NextRequest): string | null {
  const a = req.headers.get('authorization') || '';
  return a.startsWith('Bearer ') ? a.slice(7) : null;
}

export async function POST(
  req: NextRequest,
  { params }: { params: { postId: string; commentId: string } }
) {
  try {
    await ensureAdminReady();
    const { adminDb, adminAuth } = getFirebaseAdmin();

    const token = bearer(req);
    if (!token) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Unauthorized' },
        { status: 401, headers: noStore }
      );
    }
    const { uid } = await adminAuth.verifyIdToken(token, true);

    const { postId, commentId } = params;
    if (!postId || !commentId) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Post ID and comment ID are required.' },
        { status: 400, headers: noStore }
      );
    }

    const postRef = adminDb.collection(POSTS).doc(postId);
    const nestedRef = postRef.collection(SUB).doc(commentId);
    const legacyRef = adminDb.collection('comments').doc(commentId);

    let liked = false;
    let likesCount = 0;

    await adminDb.runTransaction(async (tx) => {
      // READS first
      const [nestedSnap, legacySnap] = await Promise.all([
        tx.get(nestedRef),
        tx.get(legacyRef),
      ]);

      let commentRef: FirebaseFirestore.DocumentReference;
      let data: any;

      if (nestedSnap.exists) {
        commentRef = nestedRef;
        data = nestedSnap.data();
      } else if (legacySnap.exists && (legacySnap.data() as any)?.postId === postId) {
        commentRef = legacyRef;
        data = legacySnap.data();
      } else {
        throw Object.assign(new Error('Not found'), { code: 404 });
      }

      const preCount = Math.max(0, Number(data?.likesCount ?? data?.likeCount ?? 0));
      const likeRef = commentRef.collection('likes').doc(uid);
      const likeSnap = await tx.get(likeRef);

      // WRITES after reads — toggle idempotently
      if (likeSnap.exists) {
        // Unlike
        liked = false;
        likesCount = Math.max(0, preCount - 1);
        tx.delete(likeRef);
        tx.set(
          commentRef,
          {
            likesCount: FieldValue.increment(-1),
            likeCount: FieldValue.increment(-1), // legacy mirror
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
            likeCount: FieldValue.increment(1), // legacy mirror
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }
    });

    return NextResponse.json<Api<{ liked: boolean; viewerHasLiked: boolean; likesCount: number }>>(
      { success: true, data: { liked, viewerHasLiked: liked, likesCount } },
      { status: 200, headers: noStore }
    );
  } catch (e: any) {
    if (e?.code === 404) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Not found' },
        { status: 404, headers: noStore }
      );
    }
    if (e?.code === 'auth/invalid-id-token' || e?.code === 'auth/argument-error') {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Unauthorized' },
        { status: 401, headers: noStore }
      );
    }
    // eslint-disable-next-line no-console
    console.error('[/posts/:postId/comments/:commentId/like] error', e);
    const msg =
      process.env.NODE_ENV === 'production' ? 'Server error' : String(e?.message || 'Server error');
    return NextResponse.json<Api<never>>(
      { success: false, message: msg },
      { status: 500, headers: noStore }
    );
  }
}
