// src/app/api/posts/[postId]/delete/route.ts
import { NextResponse, type NextRequest } from 'next/server';
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import type { ApiResponse } from '@/types/api';
import type { DocumentReference } from 'firebase-admin/firestore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const POSTS_COLLECTION = 'posts';
const COMMENTS_SUBCOLLECTION = 'comments';
const LIKES_SUBCOLLECTION = 'likes';              // legacy (optional)
const NOTIFICATIONS_COLLECTION = 'notifications'; // optional cleanup
const BATCH_SIZE = 400;

/** Utility to return JSON with no-store cache headers. */
function noStore<T>(body: ApiResponse<T>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      Vary: 'Authorization',
    },
  });
}

/** Delete a subcollection from a parent doc in chunks (<= 500 writes/batch). */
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

/** Delete all nested comments under a post, including each comment's likes. */
async function deleteCommentsUnderPost(
  adminDb: FirebaseFirestore.Firestore,
  postRef: DocumentReference
) {
  const colRef = postRef.collection(COMMENTS_SUBCOLLECTION);
  while (true) {
    const snap = await colRef.orderBy('__name__').limit(BATCH_SIZE).get();
    if (snap.empty) break;

    const batch = adminDb.batch();
    await Promise.all(
      snap.docs.map(async (d) => {
        // best-effort: comment likes
        await deleteSubcollection(adminDb, d.ref, LIKES_SUBCOLLECTION).catch(() => {});
        batch.delete(d.ref);
      })
    );
    await batch.commit();

    if (snap.size < BATCH_SIZE) break;
  }
}

/** Legacy cleanup: delete /comments where postId == postId (and their likes). */
async function deleteLegacyCommentsByPostId(
  adminDb: FirebaseFirestore.Firestore,
  postId: string
) {
  while (true) {
    const snap = await adminDb
      .collection('comments')
      .where('postId', '==', postId)
      .limit(BATCH_SIZE)
      .get();

    if (snap.empty) break;

    const batch = adminDb.batch();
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

/** Optional: delete top-level notifications referencing this post. */
async function deleteNotificationsByPostId(
  adminDb: FirebaseFirestore.Firestore,
  postId: string
) {
  while (true) {
    const snap = await adminDb
      .collection(NOTIFICATIONS_COLLECTION)
      .where('postId', '==', postId)
      .limit(BATCH_SIZE)
      .get();

    if (snap.empty) break;

    const batch = adminDb.batch();
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();

    if (snap.size < BATCH_SIZE) break;
  }
}

function bearerFrom(req: NextRequest): string | null {
  const auth = req.headers.get('authorization') || '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  return m ? m[1] : null;
}

/**
 * DELETE: Deletes a post by ID (hard delete).
 * Requires caller to own the post: decoded.uid must match post author.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: { postId: string } }
): Promise<NextResponse<ApiResponse<Record<string, never>>>> {
  const postId = params?.postId;
  if (!postId) {
    return noStore({ success: false, message: 'Post ID is required.' }, 400);
  }

  try {
    await ensureAdminReady();
    const { adminDb, adminAuth } = getFirebaseAdmin();

    // 1) Auth: verify ID token & map uid -> id
    const token = bearerFrom(request);
    if (!token) {
      return noStore({ success: false, message: 'Unauthorized' }, 401);
    }
    const decoded = await adminAuth.verifyIdToken(token, true); // revocation-aware
    const id = decoded.uid;

    // 2) Load post
    const postRef = adminDb.collection(POSTS_COLLECTION).doc(postId);
    const snap = await postRef.get();
    if (!snap.exists) {
      return noStore({ success: false, message: 'Post not found.' }, 404);
    }

    const post = snap.data() as any;

    // 3) Ownership check (ID-first, tolerate legacy fields)
    const authorId =
      post?.authorId ??
      post?.author?.uid ??
      post?.author?.id ??
      post?.userId ??
      null;

    if (!authorId || authorId !== id) {
      return noStore({ success: false, message: 'Forbidden' }, 403);
    }

    // 4) Delete nested comments (+ each comment's likes)
    await deleteCommentsUnderPost(adminDb, postRef);

    // 5) Delete likes directly under the post (legacy)
    await deleteSubcollection(adminDb, postRef, LIKES_SUBCOLLECTION).catch(() => {});

    // 6) Legacy cleanup + optional notifications
    await deleteLegacyCommentsByPostId(adminDb, postId).catch(() => {});
    await deleteNotificationsByPostId(adminDb, postId).catch(() => {});

    // 7) Finally delete the post
    await postRef.delete();

    return noStore({ success: true, data: {} }, 200);
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(`Error deleting post ${postId}:`, error);
    return noStore(
      { success: false, message: 'An internal server error occurred while deleting the post.' },
      500
    );
  }
}
