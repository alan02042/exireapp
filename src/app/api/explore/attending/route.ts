// src/app/api/explore/attending/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { adminDb, ensureAdminReady, adminAuth } from '@/lib/firebase-admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

function cacheOff() {
  return { 'Cache-Control': 'no-store' as const, Vary: 'Cookie, Authorization' as const };
}

// Optional auth: if you want to require the caller to be the same user they query,
// set REQUIRE_SELF = true. Otherwise it will allow public reads for the given userId.
const REQUIRE_SELF = false;

function bearer(req: NextRequest) {
  const m = (req.headers.get('authorization') || '').match(/^Bearer\s+(.+)$/i);
  return m?.[1]?.trim() || null;
}

function cookieCandidates(): string[] {
  const explicit = process.env.SESSION_COOKIE_NAME?.trim();
  return explicit ? [explicit, '__Host-session', 'session', '__session'] : ['__Host-session', 'session', '__session'];
}

async function decodeCaller(req: NextRequest) {
  // Prefer revocation-aware session cookie
  for (const name of cookieCandidates()) {
    const v = req.cookies.get(name)?.value;
    if (!v) continue;
    try {
      return await adminAuth.verifySessionCookie(v, true);
    } catch {/* fall through */}
  }
  // Fallback to Bearer
  const tok = bearer(req);
  if (tok) {
    try {
      return await adminAuth.verifyIdToken(tok, true);
    } catch {/* noop */}
  }
  return null;
}

function chunk<T>(arr: T[], size = 10): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function toISO(v: any): string | undefined {
  try {
    // Firestore Timestamp
    if (v?.toDate) return v.toDate().toISOString();
    // { seconds, nanoseconds }
    if (typeof v?.seconds === 'number') {
      const ms = v.seconds * 1000 + Math.floor((v.nanoseconds ?? 0) / 1e6);
      return new Date(ms).toISOString();
    }
    // string/number date
    if (typeof v === 'string' || typeof v === 'number') {
      const d = new Date(v);
      if (!Number.isNaN(d.valueOf())) return d.toISOString();
    }
  } catch {}
  return undefined;
}

export async function GET(req: NextRequest) {
  try {
    await ensureAdminReady();

    const { searchParams } = req.nextUrl;
    const userId = (searchParams.get('userId') || '').trim();
    const limitRaw = Number(searchParams.get('limit') ?? 50);
    const limit = Math.max(1, Math.min(200, Number.isFinite(limitRaw) ? limitRaw : 50));

    if (!userId) {
      return NextResponse.json({ error: 'Missing userId' }, { status: 400, headers: cacheOff() });
    }

    // Optional: enforce that caller == userId
    if (REQUIRE_SELF) {
      const caller = await decodeCaller(req);
      if (!caller?.uid || caller.uid !== userId) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: cacheOff() });
      }
    }

    // Read attendance IDs
    const attendSnap = await adminDb
      .collection('users')
      .doc(userId)
      .collection('exploreAttendance')
      .orderBy('__name__') // stable
      .limit(limit)        // cap the number of IDs we’ll resolve
      .get();

    const eventIds = attendSnap.docs.map(d => d.id);
    if (eventIds.length === 0) {
      return NextResponse.json([], { status: 200, headers: cacheOff() });
    }

    // Firestore IN supports up to 10 ids per query → chunk
    const idChunks = chunk(eventIds, 10);

    // Canonical collection: "events" (adjust if your project still uses "exploreEvents")
    const results: any[] = [];
    for (const ids of idChunks) {
      const snap = await adminDb.collection('events')
        .where('__name__', 'in', ids)
        .get();

      for (const doc of snap.docs) {
        const x = doc.data() || {};
        results.push({
          id: doc.id,
          title: String(x.name ?? x.title ?? 'Untitled event'),
          city: x.city ?? x.location?.city ?? undefined,
          venueName: x.venueName ?? x.location?.venueName ?? undefined,
          startAtISO:
            toISO(x.startAt) ??
            toISO(x.eventDate) ?? // if you store date in a different field
            undefined,
          isFree: Boolean(x.isFree ?? (typeof x.priceFrom === 'number' ? x.priceFrom === 0 : x.price === 0)),
        });
      }
    }

    // Sort by start time DESC when available, otherwise stable by id
    results.sort((a, b) => {
      const ta = a.startAtISO ? Date.parse(a.startAtISO) : 0;
      const tb = b.startAtISO ? Date.parse(b.startAtISO) : 0;
      if (tb !== ta) return tb - ta;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });

    return NextResponse.json(results.slice(0, limit), { status: 200, headers: cacheOff() });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('GET /api/explore/attending error', e);
    return NextResponse.json({ error: 'Server error' }, { status: 500, headers: cacheOff() });
  }
}
