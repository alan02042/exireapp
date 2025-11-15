// src/app/api/business-applications/pending/route.ts
import { NextResponse, type NextRequest } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const COLLECTION = 'business_applications';

type FireDoc = FirebaseFirestore.DocumentSnapshot<FirebaseFirestore.DocumentData>;

function cacheOff() {
  return { 'Cache-Control': 'no-store' as const, Vary: 'Cookie, Authorization' as const };
}

function isAdminLike(claims: any): boolean {
  if (!claims) return false;
  if (claims.admin === true || claims.moderator === true) return true;
  if (Array.isArray(claims.roles)) {
    const r = claims.roles.map((x: unknown) => String(x || '').toLowerCase());
    if (r.includes('admin') || r.includes('moderator')) return true;
  }
  if (typeof claims.role === 'string') {
    const r = claims.role.toLowerCase();
    if (r === 'admin' || r === 'moderator') return true;
  }
  return false;
}

function cookieCandidates(): string[] {
  const explicit = process.env.SESSION_COOKIE_NAME?.trim();
  return explicit ? [explicit, '__Host-session', 'session', '__session'] : ['__Host-session', 'session', '__session'];
}

async function verifyRequest(req: NextRequest) {
  // Accept a session cookie OR a Bearer token
  let decoded: any = null;

  // Try session cookies (revocation-aware)
  for (const name of cookieCandidates()) {
    const v = req.cookies.get(name)?.value;
    if (!v) continue;
    try {
      decoded = await adminAuth.verifySessionCookie(v, true);
      break;
    } catch {
      /* continue */
    }
  }

  // Fallback: Bearer ID token
  if (!decoded) {
    const authz = req.headers.get('authorization') || '';
    const bearer = authz.startsWith('Bearer ') ? authz.slice(7) : '';
    if (bearer) {
      try {
        decoded = await adminAuth.verifyIdToken(bearer, true);
      } catch {
        /* no-op */
      }
    }
  }

  if (!decoded || !isAdminLike(decoded)) {
    throw new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403, headers: cacheOff() });
  }
  return decoded;
}

// Cursor helpers: encode/decode createdAt+id for stable ordering
function encCursor(doc: FireDoc) {
  const d = doc.data() as any;
  const ts = d?.createdAt?.toMillis?.() ?? 0;
  const payload = JSON.stringify({ ts, id: doc.id });
  return Buffer.from(payload).toString('base64url');
}

function decCursor(cur?: string | null) {
  if (!cur) return null;
  try {
    const str = Buffer.from(cur, 'base64url').toString('utf8');
    const obj = JSON.parse(str) as { ts: number; id: string };
    return obj;
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  try {
    await verifyRequest(req);

    // Use req.nextUrl instead of new URL(req.url)
    const url = req.nextUrl;
    const pageSizeRaw = url.searchParams.get('pageSize');
    const after = url.searchParams.get('after');

    const pageSize = Math.max(1, Math.min(50, Number(pageSizeRaw ?? 20)));
    const cursor = decCursor(after);

    let q = adminDb
      .collection(COLLECTION)
      .where('status', '==', 'pending')
      .orderBy('createdAt', 'desc')
      .orderBy('id', 'desc') // stable tiebreaker (ensure docs have this or accept nulls)
      .limit(pageSize);

    if (cursor) {
      // Build a synthetic startAfter using createdAt + id
      const curDoc = await adminDb.collection(COLLECTION).doc(cursor.id).get();
      const curData = curDoc.data() as any | undefined;
      const curTs = curData?.createdAt ?? null;
      if (curTs) {
        q = q.startAfter(curTs, cursor.id);
      }
    }

    const snap = await q.get();
    const items = snap.docs.map((d) => {
      const data = d.data() as any;
      return {
        id: data.id ?? d.id,
        userId: data.userId ?? null,
        applicantName: data.applicantName ?? null,
        businessName: data.businessName ?? null,
        website: data.website ?? null,
        email: data.email ?? null,
        phone: data.phone ?? null,
        socials: Array.isArray(data.socials) ? data.socials : [],
        additionalNotes: data.additionalNotes ?? null,
        riskLevel: data.riskLevel ?? 'medium',
        status: data.status ?? 'pending',
        createdAt: data.createdAt?.toDate?.()?.toISOString?.() ?? null,
        updatedAt: data.updatedAt?.toDate?.()?.toISOString?.() ?? null,
      };
    });

    const last = snap.docs[snap.docs.length - 1] || null;
    const nextCursor = last ? encCursor(last) : null;

    return NextResponse.json({ items, nextCursor }, { status: 200, headers: cacheOff() });
  } catch (e: any) {
    // If verifyRequest threw a Response, pass it through
    if (e instanceof Response) return e;
    console.error('[api] pending applications error:', e);
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: cacheOff() });
  }
}
