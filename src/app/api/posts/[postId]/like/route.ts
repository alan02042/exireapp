// src/app/api/posts/[postId]/like/route.ts
import { NextResponse, type NextRequest } from 'next/server';
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import type { Auth } from 'firebase-admin/auth';
import rateLimiter from '@/lib/rate-limiter';
import { createNotification } from '@/services/notification-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

// Two windows: burst + sustained
const PER_MINUTE = rateLimiter({ uniqueTokenPerInterval: 10_000, interval: 60_000 });
const PER_5S     = rateLimiter({ uniqueTokenPerInterval: 10_000, interval: 5_000 });

function clientKey(req: NextRequest, id?: string) {
  if (id) return `id:${id}`;
  const xfwd = req.headers.get('x-forwarded-for');
  const ip = xfwd?.split(',')[0]?.trim() || '127.0.0.1';
  return `ip:${ip}`;
}

function noStore(json: any, status = 200) {
  return NextResponse.json(json, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      Vary: 'Authorization',
    },
  });
}

async function requireUser(req: NextRequest, adminAuth: Auth) {
  const authz = req.headers.get('authorization') || '';
  const m = authz.match(/^Bearer\s+(.+)$/i);
  const token = m?.[1];
  if (!token) {
    throw Object.assign(new Error('Unauthorized'), { status: 401 });
  }
  const decoded = await adminAuth.verifyIdToken(token, true); // revocation-aware
  return { uid: decoded.uid, tokenRaw: token };
}

/** Reads current safe likesCount after a tx update */
async function readSafeLikesCount(ref: FirebaseFirestore.DocumentReference) {
  const snap = await ref.get();
  const data = snap.data() as any;
  const v = Number(data?.likesCount ?? data?.likeCount ?? 0);
  return Number.isFinite(v) ? Math.max(0, v) : 0;
}

/** POST = like (idempotent) */
export async function POST(
  request: NextRequest,
  { params }: { params: { postId: string } }
) {
  const postId = params?.postId;
  if (!postId) return noStore({ success: false, message: 'Post ID is required.' }, 400);

  try {
    await ensureAdminReady();
    const { adminDb, adminAuth } = getFirebaseAdmin();

    // Auth
    const { uid } = await requireUser(request, adminAuth);

    // Rate limit per user/ip
    const key = clientKey(request, uid) + '|postLike';
    await Promise.all([
      PER_MINUTE.check(120, key), // ≤120 / 60s across posts
      PER_5S.check(12, key),      // ≤12 / 5s
    ]);

    const postRef = adminDb.collection('posts').doc(postId);
    const likeRef = postRef.collection('likes').doc(uid);

    let viewerHasLiked = true;
    let likesCount = 0;
    let authorId: string | null = null;
    let isFirstLike = false;

    await adminDb.runTransaction(async (tx) => {
      const postSnap = await tx.get(postRef);
      if (!postSnap.exists) throw Object.assign(new Error('Post not found'), { status: 404 });

      const post = postSnap.data() as any;
      authorId =
        post?.authorId ??
        post?.author?.uid ??
        post?.author?.id ??
        post?.userId ??
        null;

      const likeSnap = await tx.get(likeRef);
      if (likeSnap.exists) {
        // Already liked → idempotent "liked" state
        viewerHasLiked = true;
        isFirstLike = false;
      } else {
        // First like: set like + increment counters
        isFirstLike = true;
        viewerHasLiked = true;
        tx.set(likeRef, { uid, createdAt: FieldValue.serverTimestamp() }, { merge: true });
        tx.set(
          postRef,
          {
            likesCount: FieldValue.increment(1),
            likeCount: FieldValue.increment(1), // legacy mirror
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }
    });

    // Safe count after tx
    likesCount = await readSafeLikesCount(postRef);

    // Notify author on first-like only, skip self
    if (isFirstLike && authorId && authorId !== uid) {
      createNotification({
        recipientId: authorId,
        type: 'post_like',   // canonical
        actorId: uid,
        postId,
        title: 'Someone liked your post',
      }).catch((e) => console.warn('[notify] post_like failed', e));
    }

    return noStore({
      success: true,
      data: {
        viewerHasLiked,
        likesCount,
        // legacy mirrors:
        liked: viewerHasLiked,
        likeCount: likesCount,
      },
    });
  } catch (error: any) {
    const msg = typeof error?.message === 'string' ? error.message : 'Internal error';
    const code =
      error?.status ??
      (/not found/i.test(msg)
        ? 404
        : error?.code === 'auth/argument-error' || error?.code === 'auth/invalid-id-token'
        ? 401
        : 500);
    if (msg === 'Rate limit exceeded.') {
      return noStore({ success: false, message: 'Too many requests.' }, 429);
    }
    // eslint-disable-next-line no-console
    console.error(`[post-like:POST] post=${params?.postId}`, error);
    return noStore({ success: false, message: msg }, code);
  }
}

/** DELETE = unlike (idempotent) */
export async function DELETE(
  request: NextRequest,
  { params }: { params: { postId: string } }
) {
  const postId = params?.postId;
  if (!postId) return noStore({ success: false, message: 'Post ID is required.' }, 400);

  try {
    await ensureAdminReady();
    const { adminDb, adminAuth } = getFirebaseAdmin();

    const { uid } = await requireUser(request, adminAuth);

    // Rate limit per user/ip
    const key = clientKey(request, uid) + '|postUnlike';
    await Promise.all([
      PER_MINUTE.check(120, key),
      PER_5S.check(12, key),
    ]);

    const postRef = adminDb.collection('posts').doc(postId);
    const likeRef = postRef.collection('likes').doc(uid);

    let viewerHasLiked = false;
    let likesCount = 0;

    await adminDb.runTransaction(async (tx) => {
      const postSnap = await tx.get(postRef);
      if (!postSnap.exists) throw Object.assign(new Error('Post not found'), { status: 404 });

      const likeSnap = await tx.get(likeRef);
      if (likeSnap.exists) {
        // Remove like + decrement
        tx.delete(likeRef);
        tx.set(
          postRef,
          {
            likesCount: FieldValue.increment(-1),
            likeCount: FieldValue.increment(-1), // legacy mirror
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }
      // idempotent final state is "not liked"
      viewerHasLiked = false;
    });

    likesCount = await readSafeLikesCount(postRef);

    return noStore({
      success: true,
      data: {
        viewerHasLiked,
        likesCount,
        // legacy mirrors:
        liked: viewerHasLiked,
        likeCount: likesCount,
      },
    });
  } catch (error: any) {
    const msg = typeof error?.message === 'string' ? error.message : 'Internal error';
    const code =
      error?.status ??
      (/not found/i.test(msg)
        ? 404
        : error?.code === 'auth/argument-error' || error?.code === 'auth/invalid-id-token'
        ? 401
        : 500);
    if (msg === 'Rate limit exceeded.') {
      return noStore({ success: false, message: 'Too many requests.' }, 429);
    }
    // eslint-disable-next-line no-console
    console.error(`[post-like:DELETE] post=${params?.postId}`, error);
    return noStore({ success: false, message: msg }, code);
  }
}

// Optional hard block of other methods
export function PUT() {
  return noStore({ success: false, message: 'Method Not Allowed' }, 405);
}
