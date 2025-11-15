// src/app/api/posts/[postId]/comments/[commentId]/route.ts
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

/* ─────────────────────────────────────────────
   PATCH (edit)
   ───────────────────────────────────────────── */
export async function PATCH(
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
        { success: false, message: 'Post ID and comment ID are required' },
        { status: 400, headers: noStore }
      );
    }

    const body = await req.json().catch(() => ({}));
    const text = (typeof body?.text === 'string' ? body.text : '').trim();
    if (!text) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Text is required' },
        { status: 400, headers: noStore }
      );
    }

    // Best-effort moderation BEFORE we write
    try {
      const { moderateText } = await import('@/services/content-service');
      await moderateText(text);
    } catch {
      // ignore moderation failures; they’re logged inside the service
    }

    const nestedRef = adminDb.collection(POSTS).doc(postId).collection(SUB).doc(commentId);
    const legacyRef = adminDb.collection('comments').doc(commentId);

    const nestedSnap = await nestedRef.get();
    if (nestedSnap.exists) {
      const c = nestedSnap.data() as any;
      if ((c?.authorId ?? c?.author?.uid) !== uid) {
        return NextResponse.json<Api<never>>(
          { success: false, message: 'Forbidden' },
          { status: 403, headers: noStore }
        );
      }
      await nestedRef.update({ text, updatedAt: FieldValue.serverTimestamp() });
      return NextResponse.json<Api<{ id: string }>>(
        { success: true, data: { id: commentId } },
        { headers: noStore }
      );
    }

    const legacySnap = await legacyRef.get();
    if (!legacySnap.exists || (legacySnap.data() as any)?.postId !== postId) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Not found' },
        { status: 404, headers: noStore }
      );
    }

    const c = legacySnap.data() as any;
    if ((c?.authorId ?? c?.author?.uid) !== uid) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Forbidden' },
        { status: 403, headers: noStore }
      );
    }

    await legacyRef.update({ text, updatedAt: FieldValue.serverTimestamp() });
    return NextResponse.json<Api<{ id: string }>>(
      { success: true, data: { id: commentId } },
      { headers: noStore }
    );
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[/posts/:postId/comments/:commentId PATCH] error', e);
    return NextResponse.json<Api<never>>(
      { success: false, message: 'Failed to update comment' },
      { status: 500, headers: noStore }
    );
  }
}

/* ─────────────────────────────────────────────
   DELETE
   ───────────────────────────────────────────── */
export async function DELETE(
  req: NextRequest,
  { params }: { params: { postId: string; commentId: string } }
) {
  const { postId, commentId } = params;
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

    if (!postId || !commentId) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Post ID and comment ID are required' },
        { status: 400, headers: noStore }
      );
    }

    const postRef = adminDb.collection(POSTS).doc(postId);
    const nestedRef = postRef.collection(SUB).doc(commentId);
    const legacyRef = adminDb.collection('comments').doc(commentId);

    let which: 'nested' | 'legacy' = 'nested';
    let parentId: string | null = null;
    let replyCount = 0;

    // All reads before writes
    await adminDb.runTransaction(async (tx) => {
      const postSnap = await tx.get(postRef);
      const nestedSnap = await tx.get(nestedRef);
      const legacySnap = await tx.get(legacyRef);
      if (!postSnap.exists) throw Object.assign(new Error('not-found'), { code: 404 });

      let data: any | null = null;
      if (nestedSnap.exists) {
        which = 'nested';
        data = nestedSnap.data();
      } else if (legacySnap.exists && (legacySnap.data() as any)?.postId === postId) {
        which = 'legacy';
        data = legacySnap.data();
      } else {
        throw Object.assign(new Error('not-found'), { code: 404 });
      }

      const authorId = data?.authorId ?? data?.author?.uid ?? null;
      const wasDeleted = data?.deleted === true;
      if (authorId !== uid) throw Object.assign(new Error('forbidden'), { code: 403 });

      parentId = data?.parentId ?? null;
      replyCount = Math.max(0, Number(data?.replyCount ?? data?.repliesCount ?? 0));

      let parentNestedSnap: FirebaseFirestore.DocumentSnapshot | null = null;
      let parentLegacySnap: FirebaseFirestore.DocumentSnapshot | null = null;
      let parentNestedRef: FirebaseFirestore.DocumentReference | null = null;
      let parentLegacyRef: FirebaseFirestore.DocumentReference | null = null;

      if (parentId) {
        parentNestedRef = postRef.collection(SUB).doc(parentId);
        parentLegacyRef = adminDb.collection('comments').doc(parentId);
        [parentNestedSnap, parentLegacySnap] = await Promise.all([
          tx.get(parentNestedRef),
          tx.get(parentLegacyRef),
        ]);
      }

      // Writes begin

      // decrement post.commentsCount only for top-level and not already deleted
      if (!wasDeleted && !parentId) {
        tx.set(
          postRef,
          { commentsCount: FieldValue.increment(-1), updatedAt: FieldValue.serverTimestamp() },
          { merge: true }
        );
      }

      // decrement parent reply counters if needed
      if (!wasDeleted && parentId) {
        if (parentNestedSnap?.exists && parentNestedRef) {
          tx.set(
            parentNestedRef,
            {
              repliesCount: FieldValue.increment(-1),
              replyCount: FieldValue.increment(-1),
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );
        } else if (parentLegacySnap?.exists && parentLegacyRef) {
          tx.set(
            parentLegacyRef,
            {
              repliesCount: FieldValue.increment(-1),
              replyCount: FieldValue.increment(-1),
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );
        }
      }

      // delete the comment
      tx.delete(which === 'nested' ? nestedRef : legacyRef);
    });

    // Cleanup (best effort)
    await deleteSubcollection(adminDb, which === 'nested' ? nestedRef : legacyRef, 'likes').catch(
      () => {}
    );

    if (replyCount > 0) {
      // nested replies
      const col = postRef.collection(SUB);
      while (true) {
        const snap = await col.where('parentId', '==', commentId).limit(400).get();
        if (snap.empty) break;
        const batch = adminDb.batch();
        for (const d of snap.docs) {
          await deleteSubcollection(adminDb, d.ref, 'likes').catch(() => {});
          batch.delete(d.ref);
        }
        await batch.commit();
        if (snap.size < 400) break;
      }

      // legacy replies
      const legacyCol = adminDb.collection('comments');
      while (true) {
        const snap = await legacyCol
          .where('parentId', '==', commentId)
          .where('postId', '==', postId)
          .limit(400)
          .get();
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
      { headers: noStore }
    );
  } catch (e: any) {
    if (e?.code === 403) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Forbidden' },
        { status: 403, headers: noStore }
      );
    }
    if (e?.code === 404) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Not found' },
        { status: 404, headers: noStore }
      );
    }
    const message =
      process.env.NODE_ENV === 'production'
        ? 'Internal error deleting comment'
        : String(e?.message || 'Internal error deleting comment');
    // eslint-disable-next-line no-console
    console.error('[/posts/:postId/comments/:commentId DELETE] error', e);
    return NextResponse.json<Api<never>>(
      { success: false, message },
      { status: 500, headers: noStore }
    );
  }
}
