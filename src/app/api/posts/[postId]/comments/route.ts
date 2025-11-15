// src/app/api/posts/[postId]/comments/route.ts
import { safeJson } from '@/lib/safe-json';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { USER_PROFILE_COLLECTION } from '@/lib/constants';
import rateLimiter from '@/lib/rate-limiter';
import type { CommentDoc } from '@/types/comment';
import { MAX_REPLY_DEPTH, MAX_DIRECT_REPLIES } from '@/types/comment';
import { createNotification } from '@/services/notification-service';
import { moderateText } from '@/services/content-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const POSTS_COLLECTION = 'posts';
const COMMENTS_SUBCOLLECTION = 'comments';
const noStore = { 'Cache-Control': 'no-store' as const };

const limiter = rateLimiter({ uniqueTokenPerInterval: 500, interval: 60_000 });

/* ─────────────────────────────────────────────
   Helpers
   ───────────────────────────────────────────── */
const AddBody = z.object({
  text: z.string().trim().min(1).max(5000),
  parentId: z.string().min(1).optional().nullable(),
  replyToUserId: z.string().min(1).optional().nullable(),
});

const safeString = (v?: string | null) => (typeof v === 'string' ? v : '');
const normalizeHandle = (h?: string | null) => safeString(h).replace(/^@+/, '').trim();

const toMillis = (t: any) => {
  try {
    if (t?.toDate) return t.toDate().getTime();
    if (typeof t === 'string' || typeof t === 'number') return new Date(t).getTime();
    if (typeof t?._seconds === 'number')
      return t._seconds * 1000 + Math.floor((t._nanoseconds ?? 0) / 1e6);
    if (typeof t?.seconds === 'number')
      return t.seconds * 1000 + Math.floor((t.nanoseconds ?? 0) / 1e6);
  } catch {}
  return 0;
};

const normalizeParentQuery = (sp: URLSearchParams) => {
  const raw = sp.get('parentId');
  return raw === null || raw === '' || raw === 'null' || raw === 'undefined' ? null : raw;
};

/* ─────────────────────────────────────────────
   GET
   ───────────────────────────────────────────── */
export async function GET(request: NextRequest, { params }: { params: { postId: string } }) {
  const postId = params?.postId;
  if (!postId) {
    return safeJson(
      { success: false, message: 'Post ID is required.' },
      { status: 400, headers: noStore }
    );
  }

  await ensureAdminReady();
  const { adminDb, adminAuth } = getFirebaseAdmin();

  // map nested subcollection doc -> CommentDoc
  const mapSub = (d: FirebaseFirestore.QueryDocumentSnapshot): CommentDoc => {
    const data = d.data() as any;
    const a = data.author ?? data.user ?? {};
    const uid = a?.uid ?? data.authorId ?? data.userId ?? '';
    return {
      id: d.id,
      postId,
      authorId: String(data.authorId ?? data.userId ?? uid ?? ''),
      author: a
        ? {
            uid: String(uid || ''),
            name: safeString(a.name) || 'Anonymous',
            handle: normalizeHandle(a.handle),
            avatarUrl: a.avatarUrl ?? a.photoURL ?? null,
            photoURL: a.photoURL ?? null,
          }
        : undefined,
      text: data.text ?? '',
      parentId: data.parentId ?? null,
      replyToUserId: data.replyToUserId ?? null,
      rootId: data.rootId ?? (data.parentId ? data.parentId : null),
      depth: (typeof data.depth === 'number' ? data.depth : (data.parentId ? 1 : 0)) as 0 | 1 | 2,
      timestamp: data.timestamp ?? data.createdAt ?? null,
      createdAt: data.createdAt ?? data.timestamp ?? undefined,
      likesCount:
        (typeof data.likesCount === 'number' ? data.likesCount : data.likeCount) ?? 0,
      repliesCount:
        typeof data.repliesCount === 'number'
          ? data.repliesCount
          : typeof data.replyCount === 'number'
          ? data.replyCount
          : 0,
      replyCount:
        typeof data.replyCount === 'number'
          ? data.replyCount
          : undefined,
      deleted: Boolean(data.deleted),
    };
  };

  // map legacy /comments doc (top-level only) -> CommentDoc
  const mapLegacy = (d: FirebaseFirestore.QueryDocumentSnapshot): CommentDoc => {
    const data = d.data() as any;
    const a = data.author ?? data.user ?? {};
    const uid = a?.uid ?? data.authorId ?? data.userId ?? '';
    return {
      id: d.id,
      postId,
      authorId: String(data.authorId ?? data.userId ?? uid ?? ''),
      author: a
        ? {
            uid: String(uid || ''),
            name: safeString(a.name) || 'Anonymous',
            handle: normalizeHandle(a.handle),
            avatarUrl: a.avatarUrl ?? a.photoURL ?? null,
            photoURL: a.photoURL ?? null,
          }
        : undefined,
      text: data.text ?? '',
      parentId: null,
      replyToUserId: null,
      rootId: null,
      depth: 0,
      timestamp: data.timestamp ?? data.createdAt ?? null,
      createdAt: data.createdAt ?? data.timestamp ?? undefined,
      likesCount:
        (typeof data.likesCount === 'number' ? data.likesCount : data.likeCount) ?? 0,
      repliesCount: typeof data.replyCount === 'number' ? data.replyCount : 0,
      replyCount: typeof data.replyCount === 'number' ? data.replyCount : undefined,
      deleted: Boolean(data.deleted),
    };
  };

  try {
    const postRef = adminDb.collection(POSTS_COLLECTION).doc(postId);
    const postDoc = await postRef.get();
    if (!postDoc.exists) {
      return safeJson(
        { success: false, message: 'Post not found.' },
        { status: 404, headers: noStore }
      );
    }

    const sp = request.nextUrl.searchParams;
    const parentId = normalizeParentQuery(sp);

    let results: CommentDoc[] = [];

    // Preferred: nested subcollection query by parentId (ordered)
    try {
      const col = postRef.collection(COMMENTS_SUBCOLLECTION);

      // Build query WITHOUT filtering on "deleted" to include legacy docs missing the field.
      const q =
        parentId === null
          // top-level: fetch all and filter in memory to include docs with parentId = null OR missing
          ? col.orderBy('createdAt', 'asc').limit(400)
          : col.where('parentId', '==', parentId).orderBy('createdAt', 'asc').limit(400);

      const snap = await q.get();

      results = snap.docs
        .map(mapSub)
        .filter((c) => {
          if (c.deleted) return false;
          return parentId === null
            ? c.parentId === null || typeof c.parentId === 'undefined'
            : c.parentId === parentId;
        });
    } catch (err: any) {
      const looksLikeIndexIssue = err?.code === 9 || /index/i.test(String(err?.message || ''));
      if (!looksLikeIndexIssue) throw err;

      // Fallback without orderBy
      const col = postRef.collection(COMMENTS_SUBCOLLECTION);
      const q =
        parentId === null
          ? col.limit(400)
          : col.where('parentId', '==', parentId).limit(400);

      const snap = await q.get();

      results = snap.docs
        .map(mapSub)
        .filter((c) => {
          if (c.deleted) return false;
          return parentId === null
            ? c.parentId === null || typeof c.parentId === 'undefined'
            : c.parentId === parentId;
        })
        .sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
    }

    // Legacy fallback (top-level only)
    if (results.length === 0 && parentId === null) {
      try {
        const legacySnap = await adminDb
          .collection('comments')
          .where('postId', '==', postId)
          .orderBy('createdAt', 'asc')
          .get();

        if (!legacySnap.empty) {
          results = legacySnap.docs.map(mapLegacy).filter((c) => !c.deleted);
        }
      } catch (err: any) {
        const looksLikeIndexIssue = err?.code === 9 || /index/i.test(String(err?.message || ''));
        if (!looksLikeIndexIssue) throw err;

        const legacySnap = await adminDb
          .collection('comments')
          .where('postId', '==', postId)
          .get();

        results = legacySnap.docs
          .map(mapLegacy)
          .filter((c) => !c.deleted)
          .sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
      }
    }

    // Final safety: ensure consistent sort even if some have only timestamp
    results.sort(
      (a, b) =>
        toMillis(a.createdAt ?? a.timestamp) - toMillis(b.createdAt ?? b.timestamp)
    );

    // Identify viewer (for viewerHasLiked)
    let viewerUid: string | null = null;
    try {
      const authHeader = request.headers.get('authorization') || '';
      const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
      if (idToken) viewerUid = (await adminAuth.verifyIdToken(idToken)).uid;
    } catch {
      // ignore
    }

    // Attach viewerHasLiked (check nested first, then legacy likes)
    if (viewerUid && results.length) {
      const checks = await Promise.all(
        results.map(async (c) => {
          if (c.deleted) return false;
          try {
            const nested = await adminDb
              .collection(POSTS_COLLECTION)
              .doc(postId)
              .collection(COMMENTS_SUBCOLLECTION)
              .doc(c.id)
              .collection('likes')
              .doc(viewerUid!)
              .get();
            if (nested.exists) return true;

            const legacy = await adminDb
              .collection('comments')
              .doc(c.id)
              .collection('likes')
              .doc(viewerUid!)
              .get();
            return legacy.exists;
          } catch {
            return false;
          }
        })
      );
      results = results.map((c, i) => ({ ...c, viewerHasLiked: checks[i] }));
    }

    const res = safeJson({ success: true, data: { comments: results } });
    res.headers.set('Cache-Control', 'no-store');
    return res;
  } catch (error) {
    console.error(`[comments.get] post=${postId}`, error);
    return safeJson(
      { success: false, message: 'Failed to fetch comments.' },
      { status: 500, headers: noStore }
    );
  }
}

/* ─────────────────────────────────────────────
   POST
   ───────────────────────────────────────────── */
export async function POST(request: NextRequest, { params }: { params: { postId: string } }) {
  const postId = params?.postId;
  if (!postId) {
    return safeJson(
      { success: false, message: 'Post ID is required.' },
      { status: 400, headers: noStore }
    );
  }

  try {
    await ensureAdminReady();
    const { adminDb, adminAuth } = getFirebaseAdmin();

    // Auth
    const authHeader = request.headers.get('authorization') || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
    if (!idToken) {
      return safeJson(
        { success: false, message: 'Unauthorized.' },
        { status: 401, headers: noStore }
      );
    }
    const { uid } = await adminAuth.verifyIdToken(idToken, true);

    // Rate limit
    await limiter.check(6, `${uid}|comment-create|${postId}`);

    // Body + normalize "null"/"" -> null
    const json = await request.json().catch(() => null);
    const parsed = AddBody.safeParse(json);
    if (!parsed.success) {
      return safeJson(
        { success: false, message: parsed.error.issues.map((i) => i.message).join(', ') },
        { status: 400, headers: noStore }
      );
    }
    const { text, replyToUserId } = parsed.data;
    const rawParentId = parsed.data.parentId ?? null;
    const parentId =
      rawParentId && (rawParentId === 'null' || rawParentId === '') ? null : rawParentId;
    const trimmed = text.trim();

    // Moderation (best effort)
    try {
      await moderateText(trimmed);
    } catch {
      // ignore; logged inside service
    }

    // Author denorm
    const userDoc = await adminDb.collection(USER_PROFILE_COLLECTION).doc(uid).get();
    if (!userDoc.exists) {
      return safeJson(
        { success: false, message: 'User profile not found.' },
        { status: 404, headers: noStore }
      );
    }
    const u = (userDoc.data() as any) || {};
    const author = {
      uid,
      name: safeString(u?.name) || 'Anonymous',
      handle: normalizeHandle(u?.handle),
      avatarUrl: u?.avatarUrl ?? u?.photoURL ?? null,
      photoURL: u?.photoURL ?? null,
    };

    const postRef = adminDb.collection(POSTS_COLLECTION).doc(postId);
    const commentsCol = postRef.collection(COMMENTS_SUBCOLLECTION);

    // resolve parent from nested OR legacy
    let parentAuthorId: string | null = null;
    let parentRef: FirebaseFirestore.DocumentReference | null = null;
    let parentDepth: 0 | 1 | 2 = 0;
    let parentRootId: string | null = null;
    let parentRepliesCount = 0;

    if (parentId) {
      const nestedRef = commentsCol.doc(parentId);
      const nestedSnap = await nestedRef.get();

      if (nestedSnap.exists) {
        parentRef = nestedRef;
        const pdata = nestedSnap.data() as any;
        parentAuthorId = pdata?.authorId ?? pdata?.userId ?? null;
        parentDepth = (typeof pdata?.depth === 'number' ? pdata.depth : (pdata?.parentId ? 1 : 0)) as 0 | 1 | 2;
        parentRootId = pdata?.rootId ?? (pdata?.parentId ? pdata.parentId : null);
        parentRepliesCount =
          typeof pdata?.repliesCount === 'number'
            ? pdata.repliesCount
            : (typeof pdata?.replyCount === 'number' ? pdata.replyCount : 0);
      } else {
        const legacyRef = adminDb.collection('comments').doc(parentId);
        const legacySnap = await legacyRef.get();
        if (!legacySnap.exists) {
          return safeJson(
            { success: false, message: 'Parent comment not found.' },
            { status: 400, headers: noStore }
          );
        }
        const l = legacySnap.data() as any;
        if (l?.postId && l.postId !== postId) {
          return safeJson(
            { success: false, message: 'Parent belongs to a different post.' },
            { status: 400, headers: noStore }
          );
        }
        parentRef = legacyRef; // parent lives in legacy collection
        parentAuthorId = l?.authorId ?? l?.userId ?? null;
        parentDepth = (l?.parentId ? 1 : 0) as 0 | 1 | 2;
        parentRootId = null;
        parentRepliesCount = typeof l?.replyCount === 'number' ? l.replyCount : 0;
      }

      // ENFORCE depth and per-parent cap
      if (parentDepth >= MAX_REPLY_DEPTH) {
        return safeJson(
          { success: false, message: 'Replies are limited to two levels.' },
          { status: 400, headers: noStore }
        );
      }
      if (parentRepliesCount >= MAX_DIRECT_REPLIES) {
        return safeJson(
          { success: false, message: 'This thread has reached the max of 50 replies.' },
          { status: 400, headers: noStore }
        );
      }
    }

    let newCommentId = '';
    let postOwnerId: string | null = null;

    await adminDb.runTransaction(async (tx) => {
      // verify post exists + get owner
      const postSnap = await tx.get(postRef);
      if (!postSnap.exists) throw new Error('Post not found.');
      const post = postSnap.data() as any;
      postOwnerId = post?.authorId ?? post?.author?.uid ?? post?.userId ?? null;

      // create comment/reply in nested subcollection
      const depthForNew: 0 | 1 | 2 = parentId ? ((parentDepth + 1) as 1 | 2) : 0;
      const rootIdForNew: string | null = parentId ? (parentRootId ?? parentId) : null;
      const ref = commentsCol.doc();
      newCommentId = ref.id;

      tx.set(ref, {
        id: ref.id,
        postId,
        authorId: uid,
        author,
        text: trimmed,
        parentId: parentId ?? null,
        replyToUserId: replyToUserId ?? parentAuthorId ?? null,
        rootId: rootIdForNew,
        depth: depthForNew,
        timestamp: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(), // legacy compat
        likesCount: 0,
        repliesCount: 0,
        replyCount: 0,
        deleted: false,
      } as any);

      // bump post count ONLY for top-level comments (keep current semantics)
      if (!parentId) {
        tx.set(
          postRef,
          { commentsCount: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp() },
          { merge: true }
        );
      }

      // bump parent replyCount where it lives
      if (parentRef) {
        tx.set(
          parentRef,
          {
            repliesCount: FieldValue.increment(1),
            replyCount: FieldValue.increment(1), // legacy mirror
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }
    });

    // ── Notifications (best-effort) ─────────────────────────
    try {
      // Prefer explicit target (replyToUserId) when provided, else fall back.
      let recipientId =
        replyToUserId ?? (parentId ? parentAuthorId : postOwnerId);

      // Avoid self-notify; try a sensible fallback once.
      if (recipientId === uid) {
        const alt = parentId ? parentAuthorId : postOwnerId;
        recipientId = alt !== uid ? alt : null;
      }

      if (recipientId) {
        await createNotification({
          recipientId,
          type: parentId ? 'comment_reply' : 'comment',
          postId,
          // Link to the thread: parent for replies, new comment for top-level.
          commentId: parentId ? parentId : newCommentId,
          actorId: uid,
          title: parentId ? 'New reply to your comment' : 'New comment on your post',
          body: trimmed.length > 120 ? trimmed.slice(0, 117) + '…' : trimmed,
        });
      }
    } catch (e) {
      console.warn('[notify] create failed', e);
    }
    // ────────────────────────────────────────────────────────

    return safeJson(
      { success: true, data: { id: newCommentId } },
      { status: 201, headers: noStore }
    );
  } catch (error: any) {
    console.error(`[comments.post] post=${postId}`, error);
    if (typeof error?.message === 'string' && /Rate limit/i.test(error.message)) {
      return safeJson(
        { success: false, message: 'Too many requests.' },
        { status: 429, headers: noStore }
      );
    }
    if (process.env.NODE_ENV !== 'production') {
      return safeJson(
        { success: false, message: String(error?.message || 'Server error') },
        { status: 500, headers: noStore }
      );
    }
    return safeJson(
      { success: false, message: 'An internal server error occurred.' },
      { status: 500, headers: noStore }
    );
  }
}
