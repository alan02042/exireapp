// src/app/api/auth/me/route.ts
import { NextResponse, type NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { adminAuth, adminDb, ensureAdminReady } from '@/lib/firebase-admin';
import { USER_PROFILE_COLLECTION } from '@/lib/constants';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const ALLOW_UID_FALLBACK = true; // set false once all docs are canonical by userId

function cacheOff() {
  return {
    'Cache-Control': 'no-store' as const,
    Vary: 'Cookie' as const,
  };
}

/** Keep in sync with other /api/auth/* endpoints and session route. */
function cookieCandidates(): string[] {
  const explicit = process.env.SESSION_COOKIE_NAME?.trim();
  return explicit
    ? [explicit, '__Host-session', 'session', '__session']
    : ['__Host-session', 'session', '__session'];
}

function readSessionCookie(): string | null {
  const jar = cookies();
  for (const name of cookieCandidates()) {
    const v = jar.get(name)?.value;
    if (v) return v;
  }
  return null;
}

/** Safe Firestore -> JSON serializer */
function toSafe(v: any): any {
  if (v === null || typeof v !== 'object') return v;
  if (typeof v.toDate === 'function') {
    try {
      return v.toDate().toISOString();
    } catch {}
  }
  if (typeof v.path === 'string' && typeof v.id === 'string') {
    return { __ref: v.path, id: v.id };
  }
  if (typeof v.latitude === 'number' && typeof v.longitude === 'number') {
    return { __geo: { lat: v.latitude, lng: v.longitude } };
  }
  if (typeof v.toBase64 === 'function') {
    try {
      return { __bytes: v.toBase64() };
    } catch {
      return '__bytes';
    }
  }
  if (Array.isArray(v)) return v.map(toSafe);
  const out: Record<string, any> = {};
  for (const k in v) {
    try {
      out[k] = toSafe(v[k]);
    } catch (e: any) {
      out[k] = `__error_serializing_field__:${k}:${e?.message ?? 'unknown'}`;
    }
  }
  return out;
}

/** Resolve canonical userId (doc id) from Auth UID */
async function resolveUserIdFromUid(uid: string): Promise<string | null> {
  const direct = await adminDb.collection(USER_PROFILE_COLLECTION).doc(uid).get();
  if (direct.exists) return uid;

  if (!ALLOW_UID_FALLBACK) return null;

  const byUid = await adminDb
    .collection(USER_PROFILE_COLLECTION)
    .where('uid', '==', uid)
    .limit(1)
    .get();

  if (byUid.empty) return null;
  return byUid.docs[0].id;
}

export async function GET(_req: NextRequest) {
  const sessionCookie = readSessionCookie();
  if (!sessionCookie) {
    return NextResponse.json(
      { authenticated: false },
      { status: 401, headers: cacheOff() }
    );
  }

  try {
    await ensureAdminReady();

    // Verify session (revocation-aware)
    const decoded = await adminAuth.verifySessionCookie(sessionCookie, true);

    const uid = decoded.uid;
    const userId = await resolveUserIdFromUid(uid);

    // Basic user facts from the token
    const userFacts = {
      uid,
      userId: userId ?? null,
      email: (decoded as any).email ?? null,
      emailVerified: Boolean((decoded as any).email_verified),
      signInProvider: (decoded as any).firebase?.sign_in_provider ?? null,
    };

    // If we don't have a profile doc yet, return authenticated + incomplete
    if (!userId) {
      return NextResponse.json(
        { authenticated: true, profileComplete: false, user: userFacts, profile: null },
        { status: 200, headers: cacheOff() }
      );
    }

    const snap = await adminDb.collection(USER_PROFILE_COLLECTION).doc(userId).get();

    // No profile doc found — treat as incomplete
    if (!snap.exists) {
      return NextResponse.json(
        { authenticated: true, profileComplete: false, user: userFacts, profile: null },
        { status: 200, headers: cacheOff() }
      );
    }

    const raw = snap.data() || {};
    const profile = toSafe({ id: userId, uid: raw.uid ?? userId, ...raw });

    // Keep rule in sync with middleware/guards
    const dob = (profile as any).dob ?? (profile as any).dateOfBirth ?? null;
    const profileComplete = Boolean(dob && profile.city && profile.state && profile.country);

    return NextResponse.json(
      { authenticated: true, profileComplete, user: userFacts, profile },
      { status: 200, headers: cacheOff() }
    );
  } catch (error: any) {
    console.error('[GET /api/auth/me] error:', error?.message || error);
    // Invalid/expired/revoked session or admin failure
    return NextResponse.json(
      { authenticated: false },
      { status: 401, headers: cacheOff() }
    );
  }
}
