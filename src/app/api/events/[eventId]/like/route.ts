// src/app/api/events/[eventId]/like/route.ts
import { NextResponse, type NextRequest } from 'next/server';
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import type { Auth } from 'firebase-admin/auth';
import { FieldValue } from 'firebase-admin/firestore';
import rateLimiter from '@/lib/rate-limiter';
import { createNotification } from '@/services/notification-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

// Two windows: burst + sustained (same style you used for posts)
const PER_MINUTE = rateLimiter({ uniqueTokenPerInterval: 10_000, interval: 60_000 });
const PER_5S     = rateLimiter({ uniqueTokenPerInterval: 10_000, interval: 5_000 });

function cacheOff() {
  return { 'Cache-Control': 'no-store' as const, Vary: 'Authorization' as const };
}

function clientKey(req: NextRequest, id?: string) {
  if (id) return `id:${id}`;
  const xfwd = req.headers.get('x-forwarded-for');
  const ip = xfwd?.split(',')[0]?.trim() || '127.0.0.1';
  return `ip:${ip}`;
}

async function requireUser(req: NextRequest, adminAuth: Auth) {
  const authz = req.headers.get('authorization') || '';
  const m = authz.match(/^Bearer\s+(.+)$/i);
  const token = m?.[1];
  if (!token) {
    throw Object.assign(new Error('Unauthorized'), { status: 401 });
  }
  const decoded = await adminAuth.verifyIdToken(token, true);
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
  { params }: { params: { eventId: string } }
) {
  const eventId = params?.eventId;
  if (!eventId) {
    return NextResponse.json(
      { success: false, message: 'Event ID is required.' },
      { status: 400, headers: cacheOff() }
    );
  }

  try {
    await ensureAdminReady();
    const { adminAuth, adminDb } = getFirebaseAdmin();

    // Auth
    const { uid } = await requireUser(request, adminAuth);

    // Rate limit per user/ip
    const key = clientKey(request, uid) + '|eventLike';
    await Promise.all([
      PER_MINUTE.check(120, key), // ≤120 / 60s across events
      PER_5S.check(12, key),      // ≤12 / 5s
    ]);

    const eventRef = adminDb.collection('events').doc(eventId);
    const likeRef  = eventRef.collection('likes').doc(uid);

    let viewerHasLiked = true;
    let likesCount = 0;
    let organizerId: string | null = null;
    let isFirstLike = false;

    await adminDb.runTransaction(async (tx) => {
      const eventSnap = await tx.get(eventRef);
      if (!eventSnap.exists) throw Object.assign(new Error('Event not found'), { status: 404 });

      const ev = eventSnap.data() as any;
      organizerId =
        ev?.organizerId ??
        ev?.authorId ??
        ev?.createdBy ??
        ev?.ownerId ??
        ev?.organizer?.uid ??
        null;

      const likeSnap = await tx.get(likeRef);
      if (likeSnap.exists) {
        // Already liked → idempotent success, don't notify later
        viewerHasLiked = true;
        isFirstLike = false;
      } else {
        // First like by this user
        isFirstLike = true;
        viewerHasLiked = true;
        tx.set(likeRef, { uid, createdAt: FieldValue.serverTimestamp() }, { merge: true });
        tx.set(
          eventRef,
          {
            likesCount: FieldValue.increment(1),
            likeCount: FieldValue.increment(1), // legacy mirror
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }
    });

    // Compute safe count after tx
    likesCount = await readSafeLikesCount(eventRef);

    // Notify organizer on first-like only (not self)
    if (isFirstLike && organizerId && organizerId !== uid) {
      createNotification({
        recipientId: organizerId,
        type: 'like', // keep your existing NotificationType usage
        actorId: uid,
        eventId,
        title: 'Someone liked your event',
      }).catch((e) => console.warn('[notify] event_like failed', e));
    }

    return NextResponse.json(
      {
        success: true,
        data: {
          viewerHasLiked,
          likesCount,
          // legacy mirrors:
          liked: viewerHasLiked,
          likeCount: likesCount,
        },
      },
      { status: 200, headers: cacheOff() }
    );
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
      return NextResponse.json(
        { success: false, message: 'Too many requests.' },
        { status: 429, headers: cacheOff() }
      );
    }
    // eslint-disable-next-line no-console
    console.error(`[event-like:POST] event=${params?.eventId}`, error);
    return NextResponse.json(
      { success: false, message: msg },
      { status: code, headers: cacheOff() }
    );
  }
}

/** DELETE = unlike (idempotent) */
export async function DELETE(
  request: NextRequest,
  { params }: { params: { eventId: string } }
) {
  const eventId = params?.eventId;
  if (!eventId) {
    return NextResponse.json(
      { success: false, message: 'Event ID is required.' },
      { status: 400, headers: cacheOff() }
    );
  }

  try {
    await ensureAdminReady();
    const { adminAuth, adminDb } = getFirebaseAdmin();

    // Auth
    const { uid } = await requireUser(request, adminAuth);

    // Rate limit per user/ip
    const key = clientKey(request, uid) + '|eventUnlike';
    await Promise.all([
      PER_MINUTE.check(120, key),
      PER_5S.check(12, key),
    ]);

    const eventRef = adminDb.collection('events').doc(eventId);
    const likeRef  = eventRef.collection('likes').doc(uid);

    let viewerHasLiked = false;
    let likesCount = 0;

    await adminDb.runTransaction(async (tx) => {
      const eventSnap = await tx.get(eventRef);
      if (!eventSnap.exists) throw Object.assign(new Error('Event not found'), { status: 404 });

      const likeSnap = await tx.get(likeRef);
      if (likeSnap.exists) {
        // Remove like and decrement counters
        tx.delete(likeRef);
        tx.set(
          eventRef,
          {
            likesCount: FieldValue.increment(-1),
            likeCount: FieldValue.increment(-1), // legacy mirror
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }
      viewerHasLiked = false; // idempotent result
    });

    likesCount = await readSafeLikesCount(eventRef);

    return NextResponse.json(
      {
        success: true,
        data: {
          viewerHasLiked,
          likesCount,
          // legacy mirrors:
          liked: viewerHasLiked,
          likeCount: likesCount,
        },
      },
      { status: 200, headers: cacheOff() }
    );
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
      return NextResponse.json(
        { success: false, message: 'Too many requests.' },
        { status: 429, headers: cacheOff() }
      );
    }
    // eslint-disable-next-line no-console
    console.error(`[event-like:DELETE] event=${params?.eventId}`, error);
    return NextResponse.json(
      { success: false, message: msg },
      { status: code, headers: cacheOff() }
    );
  }
}

// Optional hard block of other methods
export function PUT() {
  return NextResponse.json(
    { success: false, message: 'Method Not Allowed' },
    { status: 405, headers: cacheOff() }
  );
}
