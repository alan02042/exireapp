// src/app/api/explore/events/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { adminDb, ensureAdminReady } from '@/lib/firebase-admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

function cacheOff() {
  return { 'Cache-Control': 'no-store' as const };
}

/** JSON-safe serialization (duck-typing for Firestore Timestamp) */
function serialize(data: Record<string, any>) {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v && typeof v === 'object' && typeof (v as any).toDate === 'function') {
      out[k] = (v as any).toDate().toISOString();
    } else {
      out[k] = v;
    }
  }
  return out;
}

/** Parse an integer with sane defaults/bounds */
function parseLimit(raw: string | null, def = 50, min = 1, max = 100) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return def;
  return Math.min(Math.max(Math.floor(n), min), max);
}

export async function GET(req: NextRequest) {
  try {
    await ensureAdminReady();

    const { searchParams } = req.nextUrl;
    const city = (searchParams.get('city') || '').trim() || undefined;
    const limit = parseLimit(searchParams.get('limit'), 50, 1, 100);
    const cursor = (searchParams.get('cursor') || '').trim() || undefined; // expects a document ID

    let q: FirebaseFirestore.Query<FirebaseFirestore.DocumentData> =
      adminDb.collection('events').orderBy('createdAt', 'desc').limit(limit);

    if (city) {
      q = adminDb
        .collection('events')
        .where('city', '==', city)
        .orderBy('createdAt', 'desc')
        .limit(limit);
    }

    if (cursor) {
      // startAfter(doc) to respect the same ordering
      const doc = await adminDb.collection('events').doc(cursor).get();
      if (doc.exists) {
        q = q.startAfter(doc);
      }
    }

    const snap = await q.get();

    const data = snap.docs.map((d) => ({
      id: d.id,
      ...serialize(d.data()),
    }));

    const nextCursor = snap.size === limit ? snap.docs[snap.docs.length - 1].id : null;

    return NextResponse.json({ success: true, data, nextCursor }, { headers: cacheOff() });
  } catch (e: any) {
    // eslint-disable-next-line no-console
    console.error('GET /api/explore/events error:', e);
    return NextResponse.json(
      { success: false, message: e?.message || 'Internal error' },
      { status: 500, headers: cacheOff() }
    );
  }
}
