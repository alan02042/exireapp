// src/app/api/events/[eventId]/comments/route.ts
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { USER_PROFILE_COLLECTION } from '@/lib/constants';
import rateLimiter from '@/lib/rate-limiter';
import { moderateText } from '@/services/content-service';
import { createNotification } from '@/services/notification-service';
import { encodeCursor, decodeCursor, type CursorShape } from '@/lib/cursor';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const EVENTS = 'events';
const SUB = 'comments';
const PAGE_SIZE_MAX = 200;

type Api<T> = { success: true; data: T } | { success: false; message: string };

function cacheOff() {
  return { 'Cache-Control': 'no-store' as const, Vary: 'Authorization' as const };
}

const AddBody = z.object({
  text: z.string().trim().min(1).max(5000),
  parentId: z.string().min(1).optional().nullable(),
  replyToUserId: z.string().min(1).optional().nullable(),
});

const limiter = rateLimiter({ uniqueTokenPerInterval: 500, interval: 60_000 });

function bearer(req: NextRequest): string | null {
  const a = req.headers.get('authorization') || '';
  return a.startsWith('Bearer ') ? a.slice(7) : null;
}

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

/* ─────────────────────────────────────────────
   GET (list with cursor)
   ───────────────────────────────────────────── */
export async function GET(
  req: NextRequest,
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
    const { adminDb } = getFirebaseAdmin();

    const sp = req.nextUrl.searchParams;
    const parentIdRaw = sp.get('parentId');
    const limitParam = Number(sp.get('limit') || '50');
    const limit = Math.max(
      1,
      Math.min(PAGE_SIZE_MAX, Number.isFinite(limitParam) ? limitParam : 50)
    );
    const cursorRaw = sp.get('cursor');

    // Properly narrow the decoded cursor to { createdAtMs, docId }
    const decodedRaw = decodeCursor(cursorRaw || undefined);
    let cursor: { createdAtMs: number; docId: string } | undefined;
    if (
      decodedRaw &&
      typeof decodedRaw === 'object' &&
      'createdAtMs' in decodedRaw &&
      'docId' in decodedRaw
    ) {
      const c = decodedRaw as CursorShape & { createdAtMs: number; docId: string };
      cursor = { createdAtMs: Number(c.createdAtMs), docId: String(c.docId) };
    }

    const eventRef = adminDb.collection(EVENTS).doc(eventId);
    const exists = await eventRef.get();
    if (!exists.exists) {
      return NextResponse.json(
        { success: false, message: 'Event not found.' } as Api<never>,
        { status: 404, headers: cacheOff() }
      );
    }

    const col = eventRef.collection(SUB);

    // Base query (order for cursor pagination)
    let q: FirebaseFirestore.Query = col
      .orderBy('createdAt', 'desc')
      .orderBy('__name__', 'desc')
      .limit(limit + 1);

    if (
      parentIdRaw &&
      parentIdRaw !== 'null' &&
      parentIdRaw !== 'undefined' &&
      parentIdRaw !== ''
    ) {
      q = (col.where('parentId', '==', parentIdRaw) as FirebaseFirestore.Query)
        .orderBy('createdAt', 'desc')
        .orderBy('__name__', 'desc')
        .limit(limit + 1);
    }

    if (cursor) {
      q = q.startAfter(new Date(cursor.createdAtMs), cursor.docId);
    }

    const snap = await q.get();

    // If top-level, parentId should be null or missing; filter after query
    let docs = snap.docs;
    const isTopLevel =
      !parentIdRaw || parentIdRaw === 'null' || parentIdRaw === 'undefined' || parentIdRaw === '';
    if (isTopLevel) {
      docs = docs.filter((d) => {
        const pd = (d.data() as any)?.parentId;
        return pd === null || typeof pd === 'undefined';
      });
    }

    const hasMore = docs.length > limit;
    const page = hasMore ? docs.slice(0, limit) : docs;

    const comments = page.map((d) => {
      const data = d.data() as any;
      const a = data.author ?? {};
      return {
        id: d.id,
        eventId,
        text: String(data.text ?? ''),
        authorId: String(data.authorId ?? a?.uid ?? data.userId ?? ''),
        author:
          a && typeof a === 'object'
            ? {
                uid: String(a.uid ?? ''),
                name: String(a.name ?? 'Anonymous'),
                handle: typeof a.handle === 'string' ? a.handle.replace(/^@+/, '') : '',
                avatarUrl: a.avatarUrl ?? a.photoURL ?? null,
                photoURL: a.photoURL ?? null,
              }
            : undefined,
        parentId: data.parentId ?? null,
        replyToUserId: data.replyToUserId ?? null,
        rootId: data.rootId ?? (data.parentId ? data.parentId : null),
        depth: typeof data.depth === 'number' ? data.depth : data.parentId ? 1 : 0,
        createdAt: data.createdAt ?? data.timestamp ?? null,
        timestamp: data.timestamp ?? data.createdAt ?? null,
        likesCount: Number(data.likesCount ?? data.likeCount ?? 0) || 0,
        repliesCount: Number(data.repliesCount ?? data.replyCount ?? 0) || 0,
        deleted: Boolean(data.deleted),
      };
    });

    let nextCursor: string | undefined;
    if (hasMore) {
      const last = page[page.length - 1];
      const lastData = last.data() as any;
      const createdAtMs = toMillis(lastData?.createdAt ?? lastData?.timestamp) || Date.now();
      nextCursor = encodeCursor({ createdAtMs, docId: last.id });
    }

    return NextResponse.json(
      {
        success: true,
        data: { comments, nextCursor },
      } as Api<{ comments: any[]; nextCursor?: string }>,
      { status: 200, headers: cacheOff() }
    );
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[events.comments.GET]', e);
    const msg =
      process.env.NODE_ENV === 'production'
        ? 'Failed to fetch comments.'
        : String((e as any)?.message || 'Failed to fetch comments.');
    return NextResponse.json(
      { success: false, message: msg } as Api<never>,
      { status: 500, headers: cacheOff() }
    );
  }
}

/* ─────────────────────────────────────────────
   POST (add comment or reply)
   ───────────────────────────────────────────── */
export async function POST(
  req: NextRequest,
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

    const token = bearer(req);
    if (!token) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized' } as Api<never>,
        { status: 401, headers: cacheOff() }
      );
    }
    const { uid } = await adminAuth.verifyIdToken(token, true);

    await limiter.check(8, `${uid}|event-comment|${eventId}`);

    const body = await req.json().catch(() => null);
    const parsed = AddBody.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          message: parsed.error.issues.map((i) => i.message).join(', '),
        } as Api<never>,
        { status: 400, headers: cacheOff() }
      );
    }
    const { text, parentId: parentIdRaw, replyToUserId } = parsed.data;
    const trimmed = text.trim();

    try {
      await moderateText(trimmed);
    } catch {
      // best-effort; service logs internally
    }

    // Author denorm
    const userSnap = await adminDb.collection(USER_PROFILE_COLLECTION).doc(uid).get();
    if (!userSnap.exists) {
      return NextResponse.json(
        { success: false, message: 'User profile not found.' } as Api<never>,
        { status: 404, headers: cacheOff() }
      );
    }
    const u = (userSnap.data() as any) || {};
    const author = {
      uid,
      name: String(u?.name || 'Anonymous'),
      handle: typeof u?.handle === 'string' ? u.handle.replace(/^@+/, '') : '',
      avatarUrl: u?.avatarUrl ?? u?.photoURL ?? null,
      photoURL: u?.photoURL ?? null,
    };

    const eventRef = adminDb.collection(EVENTS).doc(eventId);
    const commentsCol = eventRef.collection(SUB);

    // Resolve parent (if any)
    let parentRef: FirebaseFirestore.DocumentReference | null = null;
    let parentAuthorId: string | null = null;
    let parentDepth: 0 | 1 | 2 = 0;
    let parentRootId: string | null = null;

    const parentId =
      parentIdRaw && (parentIdRaw === 'null' || parentIdRaw === '')
        ? null
        : parentIdRaw ?? null;

      if (parentId) {
        const pSnap = await commentsCol.doc(parentId).get();
        if (!pSnap.exists) {
          return NextResponse.json(
            { success: false, message: 'Parent comment not found.' } as Api<never>,
            { status: 400, headers: cacheOff() }
          );
        }
      
        parentRef = pSnap.ref;
        const pdata = pSnap.data() as any;
      
        parentAuthorId =
          pdata?.authorId ??
          pdata?.userId ??
          pdata?.author?.uid ??
          null;
      
        parentDepth = (
          typeof pdata?.depth === 'number'
            ? pdata.depth
            : pdata?.parentId
            ? 1
            : 0
        ) as 0 | 1 | 2;
      
        parentRootId =
          pdata?.rootId ??
          (pdata?.parentId ? pdata.parentId : null);
      
        // ⚠️ Unused variable → prefix with _ to satisfy ESLint
        const _parentRepliesCount =
          typeof pdata?.repliesCount === 'number'
            ? pdata.repliesCount
            : typeof pdata?.replyCount === 'number'
            ? pdata.replyCount
            : 0;
      }

    let newCommentId = '';
    let organizerId: string | null = null;

    await adminDb.runTransaction(async (tx) => {
      const evt = await tx.get(eventRef);
      if (!evt.exists) throw Object.assign(new Error('Event not found'), { code: 404 });

      const ev = evt.data() as any;
      organizerId =
        ev?.organizerId ??
        ev?.creatorId ??
        ev?.authorId ??
        ev?.userId ??
        ev?.author?.uid ??
        null;

      const depthForNew: 0 | 1 | 2 = parentId ? ((parentDepth + 1) as 1 | 2) : 0;
      const rootIdForNew: string | null = parentId ? (parentRootId ?? parentId) : null;

      const ref = commentsCol.doc();
      newCommentId = ref.id;

      tx.set(ref, {
        id: ref.id,
        eventId,
        authorId: uid,
        author,
        text: trimmed,
        parentId: parentId ?? null,
        replyToUserId: replyToUserId ?? parentAuthorId ?? null,
        rootId: rootIdForNew,
        depth: depthForNew,
        timestamp: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
        likesCount: 0,
        repliesCount: 0,
        replyCount: 0,
        deleted: false,
      } as any);

      // bump event-level count only for top-level comments
      if (!parentId) {
        tx.set(
          eventRef,
          {
            commentsCount: FieldValue.increment(1),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }

      // bump parent replies count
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

    // Notifications (best-effort)
    try {
      let recipientId = replyToUserId ?? (parentId ? parentAuthorId : organizerId);
      if (recipientId === uid) {
        const alt = parentId ? parentAuthorId : organizerId;
        recipientId = alt !== uid ? alt : null;
      }
      if (recipientId) {
        await createNotification({
          recipientId,
          type: parentId ? 'comment_reply' : 'comment',
          commentId: parentId ? parentId : newCommentId,
          actorId: uid,
          title: parentId ? 'New reply to your comment' : 'New comment on your event',
          body: trimmed.length > 120 ? trimmed.slice(0, 117) + '…' : trimmed,
        });
      }
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[notify] event comment create failed', e);
    }

    return NextResponse.json(
      { success: true, data: { id: newCommentId } } as Api<{ id: string }>,
      { status: 201, headers: cacheOff() }
    );
  } catch (e: any) {
    if (e?.code === 'auth/invalid-id-token' || e?.code === 'auth/argument-error') {
      return NextResponse.json(
        { success: false, message: 'Unauthorized' } as Api<never>,
        { status: 401, headers: cacheOff() }
      );
    }
    if (typeof e?.message === 'string' && /Rate limit/i.test(e.message)) {
      return NextResponse.json(
        { success: false, message: 'Too many requests.' } as Api<never>,
        { status: 429, headers: cacheOff() }
      );
    }
    // eslint-disable-next-line no-console
    console.error('[events.comments.POST]', e);
    const msg =
      process.env.NODE_ENV === 'production'
        ? 'Failed to add comment.'
        : String(e?.message || 'Failed to add comment.');
    return NextResponse.json(
      { success: false, message: msg } as Api<never>,
      { status: 500, headers: cacheOff() }
    );
  }
}
