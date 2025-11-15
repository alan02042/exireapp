// src/app/api/explore/saved/toggle/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

type Body = {
  eventId?: string;
  /** Optional denormalized snapshot to show if the live event disappears */
  snapshot?: Record<string, any> | null;
};

function cacheOff() {
  return { 'Cache-Control': 'no-store' as const };
}

function clampStr(v: unknown, max = 300) {
  return typeof v === 'string' ? v.slice(0, max) : undefined;
}

/** Remove null/undefined fields to keep the doc lean */
function compact<T extends Record<string, any>>(obj: T): Partial<T> {
  const out: Partial<T> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== null && v !== undefined) out[k as keyof T] = v as any;
  }
  return out;
}

export async function POST(req: NextRequest) {
  try {
    await ensureAdminReady();
    const { adminAuth, adminDb } = getFirebaseAdmin();

    // Auth (revocation-aware)
    const authHeader = req.headers.get('authorization') || req.headers.get('Authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
    if (!token) {
      return NextResponse.json(
        { success: false, message: 'Missing Authorization header' },
        { status: 401, headers: cacheOff() }
      );
    }
    const decoded = await adminAuth.verifyIdToken(token, true).catch(() => null);
    if (!decoded?.uid) {
      return NextResponse.json(
        { success: false, message: 'Invalid token' },
        { status: 401, headers: cacheOff() }
      );
    }
    const uid = decoded.uid;

    // Body
    let body: Body | null = null;
    try {
      body = (await req.json()) as Body;
    } catch {
      return NextResponse.json(
        { success: false, message: 'Invalid JSON body' },
        { status: 400, headers: cacheOff() }
      );
    }

    const eventId = String(body?.eventId || '').trim();
    if (!eventId) {
      return NextResponse.json(
        { success: false, message: 'eventId is required' },
        { status: 400, headers: cacheOff() }
      );
    }

    const docRef = adminDb
      .collection('users')
      .doc(uid)
      .collection('savedExploreEvents')
      .doc(eventId);

    const snap = await docRef.get();

    if (snap.exists) {
      // Unsave (idempotent)
      await docRef.delete();
      return NextResponse.json({ success: true, saved: false }, { headers: cacheOff() });
    }

    // Save (with optional compact snapshot)
    const payload: Record<string, any> = {
      eventId,
      savedAt: FieldValue.serverTimestamp(),
    };

    if (body?.snapshot && typeof body.snapshot === 'object') {
      const s = body.snapshot;
      payload.snapshot = compact({
        name: clampStr(s.name, 140),
        description: clampStr(s.description, 1000),
        imageUrl: clampStr(s.imageUrl, 500),
        eventDate: clampStr((s as any).eventDate ?? (s as any).date, 40),
        eventTime: clampStr((s as any).eventTime, 40),
        city: clampStr((s as any).city, 80),
        state: clampStr((s as any).state, 80),
        country: clampStr((s as any).country, 80),
        venue: clampStr((s as any).venue, 140),
        isFree: typeof (s as any).isFree === 'boolean' ? (s as any).isFree : undefined,
        priceMin: typeof (s as any).priceMin === 'number' ? (s as any).priceMin : undefined,
        sponsored: !!(s as any).sponsored,
        ticketUrl: clampStr((s as any).ticketUrl, 500),
        organizerHandle: clampStr((s as any).organizerHandle, 80),
        organizerAvatarUrl: clampStr((s as any).organizerAvatarUrl, 500),
      });
    }

    await docRef.set(payload, { merge: false });

    return NextResponse.json({ success: true, saved: true }, { headers: cacheOff() });
  } catch (e: any) {
    // eslint-disable-next-line no-console
    console.error('[saved/toggle] error', e);
    const msg =
      process.env.NODE_ENV === 'production'
        ? 'Internal error'
        : (e?.message || 'Internal error');
    return NextResponse.json(
      { success: false, message: msg },
      { status: 500, headers: cacheOff() }
    );
  }
}
