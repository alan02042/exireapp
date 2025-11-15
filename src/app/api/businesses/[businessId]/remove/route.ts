// src/app/api/businesses/[businessId]/admins/remove/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { ensureAdminReady, adminAuth, adminDb } from '@/lib/firebase-admin';
import { removeBusinessAdmin } from '@/lib/roles';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

function cacheOff() {
  return { 'Cache-Control': 'no-store' as const, Vary: 'Cookie, Authorization' as const };
}

const BodySchema = z.object({
  uid: z.string().min(1, 'uid is required'),
});

function isSiteAdminLike(decoded: any): boolean {
  if (!decoded) return false;
  if (decoded.admin === true || decoded.moderator === true) return true;
  if (Array.isArray(decoded.roles)) {
    const r = decoded.roles.map((x: unknown) => String(x || '').toLowerCase());
    if (r.includes('admin') || r.includes('moderator')) return true;
  }
  return false;
}

function cookieCandidates(): string[] {
  const explicit = process.env.SESSION_COOKIE_NAME?.trim();
  return explicit ? [explicit, '__Host-session', 'session', '__session'] : ['__Host-session', 'session', '__session'];
}

async function verifySessionOrBearer(req: NextRequest) {
  // Try session cookies first (revocation-aware)
  for (const name of cookieCandidates()) {
    const v = req.cookies.get(name)?.value;
    if (!v) continue;
    try {
      return await adminAuth.verifySessionCookie(v, true);
    } catch { /* try next */ }
  }
  // Fallback: Bearer ID token
  const auth = req.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token) return null;
  try {
    return await adminAuth.verifyIdToken(token, true);
  } catch {
    return null;
  }
}

async function requesterIsOwnerOfBusiness(businessId: string, requesterUid: string) {
  const snap = await adminDb
    .collection('businesses')
    .doc(businessId)
    .collection('admins')
    .doc(requesterUid)
    .get();
  return snap.exists && (snap.get('role') === 'owner');
}

export async function POST(req: NextRequest, { params }: { params: { businessId: string } }) {
  try {
    await ensureAdminReady();

    const businessId = String(params?.businessId || '').trim();
    if (!businessId) {
      return NextResponse.json({ error: 'Missing businessId in route.' }, { status: 400, headers: cacheOff() });
    }

    const decoded = await verifySessionOrBearer(req);
    if (!decoded?.uid) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: cacheOff() });
    }

    const body = await req.json().catch(() => ({}));
    const parsed = BodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ') },
        { status: 400, headers: cacheOff() }
      );
    }
    const { uid } = parsed.data;

    // Authorization: site admin/mod OR owner of this business
    const allowed =
      isSiteAdminLike(decoded) ||
      (await requesterIsOwnerOfBusiness(businessId, decoded.uid));

    if (!allowed) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: cacheOff() });
    }

    // Optional guard example:
    // if (decoded.uid === uid && !isSiteAdminLike(decoded)) {
    //   return NextResponse.json({ error: 'Owners cannot remove themselves.' }, { status: 400, headers: cacheOff() });
    // }

    // Delegate (idempotent; library should enforce last-owner protection if needed)
    await removeBusinessAdmin(businessId, uid);

    return NextResponse.json({ ok: true }, { status: 200, headers: cacheOff() });
  } catch (e: any) {
    // eslint-disable-next-line no-console
    console.error('[businesses.admins.remove] error', e);
    return NextResponse.json({ error: e?.message ?? 'Internal error' }, { status: 500, headers: cacheOff() });
  }
}
