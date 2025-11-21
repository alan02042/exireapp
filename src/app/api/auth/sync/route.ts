// src/app/api/auth/sync/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { adminAuth, adminDb, ensureAdminReady } from '@/lib/firebase-admin';
import { USER_PROFILE_COLLECTION } from '@/lib/constants';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

/* -------------------- helpers -------------------- */

function cacheOff() {
  return { 'Cache-Control': 'no-store' as const, Vary: 'Cookie' as const };
}

/** Use Domain only in production. Dev omits Domain so we can use __Host- semantics. */
function getCookieDomain(): string | undefined {
  if (process.env.NODE_ENV !== 'production') return undefined;
  const d = process.env.COOKIE_DOMAIN?.trim();
  return d || undefined;
}

function defaultCookieName(domain?: string) {
  return domain ? 'session' : '__Host-session';
}

function getCookieNameToSet(): string {
  const explicit = process.env.SESSION_COOKIE_NAME?.trim();
  const domain = getCookieDomain();
  return explicit || defaultCookieName(domain);
}

function allCookieCandidates(): Set<string> {
  const explicit = process.env.SESSION_COOKIE_NAME?.trim();
  const names = new Set<string>(['__Host-session', 'session', '__session']);
  if (explicit) names.add(explicit);
  return names;
}

function clearCookieEverywhere(name: string) {
  const jar = cookies();
  const domain = getCookieDomain();

  // Host-only / __Host-variant
  jar.set({
    name,
    value: '',
    maxAge: 0,
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
  });

  // Domain variant (prod, non-__Host)
  if (domain && name !== '__Host-session') {
    jar.set({
      name,
      value: '',
      maxAge: 0,
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
      domain,
    });
  }
}

function getExpiresInMs() {
  const days = Math.min(
    Math.max(parseInt(process.env.SESSION_TTL_DAYS || '5', 10) || 5, 1),
    14
  );
  return days * 24 * 60 * 60 * 1000;
}

function getBearer(req: NextRequest) {
  const m = (req.headers.get('authorization') || '').match(/^Bearer\s+(.+)$/i);
  return m?.[1]?.trim() || null;
}

function toSafe(v: any): any {
  if (v === null || typeof v !== 'object') return v;
  if (typeof v.toDate === 'function') {
    try {
      return v.toDate().toISOString();
    } catch {}
  }
  if (typeof v.path === 'string' && typeof v.id === 'string') return { __ref: v.path, id: v.id };
  if (typeof v.latitude === 'number' && typeof v.longitude === 'number')
    return { __geo: { lat: v.latitude, lng: v.longitude } };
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
      out[k] = `__err:${k}:${e?.message ?? 'unknown'}`;
    }
  }
  return out;
}

async function resolveUserIdFromUid(uid: string): Promise<string | null> {
  try {
    const direct = await adminDb.collection(USER_PROFILE_COLLECTION).doc(uid).get();
    if (direct.exists) return uid;

    const byUid = await adminDb
      .collection(USER_PROFILE_COLLECTION)
      .where('uid', '==', uid)
      .limit(1)
      .get();
    if (!byUid.empty) return byUid.docs[0].id;
  } catch (e) {
    console.warn(`[resolveUserIdFromUid] failed for ${uid}:`, (e as any)?.message);
  }
  return null;
}

/* -------------------- POST /api/auth/sync -------------------- */

export async function POST(req: NextRequest) {
  try {
    // Make health check non-fatal (matches /api/auth/signup)
    try {
      await ensureAdminReady();
    } catch (e) {
      console.warn('[/api/auth/sync] ensureAdminReady failed, continuing anyway:', e);
    }

    let body: any = {};
    try {
      body = await req.json();
    } catch {
      console.warn('[/api/auth/sync] No JSON body or malformed request');
    }

    const idToken = body?.idToken || getBearer(req);
    if (!idToken) {
      return NextResponse.json(
        { success: false, authenticated: false, message: 'ID token is required.' },
        { status: 400, headers: cacheOff() }
      );
    }

    const decoded = await adminAuth.verifyIdToken(idToken, false).catch(() => null);
    if (!decoded) {
      const msg =
        process.env.NODE_ENV === 'production'
          ? 'Invalid or revoked ID token.'
          : 'Invalid or revoked ID token. Check Firebase project alignment.';
      return NextResponse.json(
        { success: false, authenticated: false, message: msg },
        { status: 401, headers: cacheOff() }
      );
    }

    if (!(decoded as any)?.email_verified) {
      return NextResponse.json(
        { success: false, authenticated: false, message: 'EMAIL_NOT_VERIFIED' },
        { status: 401, headers: cacheOff() }
      );
    }

    const uid = decoded.uid;
    const expiresInMs = getExpiresInMs();
    const sessionCookie = await adminAuth.createSessionCookie(idToken, { expiresIn: expiresInMs });

    const targetName = getCookieNameToSet();
    for (const n of allCookieCandidates()) {
      if (n !== targetName) clearCookieEverywhere(n);
    }

    const domain = getCookieDomain();
    const jar = cookies();
    const baseCookie = {
      name: targetName,
      value: sessionCookie,
      maxAge: Math.floor(expiresInMs / 1000),
      httpOnly: true,
      secure: true,
      sameSite: 'lax' as const,
      path: '/',
      priority: 'high' as any,
    } as const;

    if (targetName === '__Host-session') {
      jar.set(baseCookie);
    } else {
      jar.set({ ...baseCookie, ...(domain ? { domain } : {}) } as any);
    }

    const userId = await resolveUserIdFromUid(uid);
    let profile: Record<string, any> | null = null;

    if (userId) {
      const snap = await adminDb.collection(USER_PROFILE_COLLECTION).doc(userId).get();
      if (snap.exists) {
        const raw = snap.data() || {};
        const safe = toSafe({ id: userId, uid: raw.uid ?? userId, ...raw });
        const allowed = [
          'id',
          'uid',
          'handle',
          'name',
          'email',
          'emailVerified',
          'avatarUrl',
          'photoURL',
          'city',
          'state',
          'country',
          'isProfileComplete',
          'dob',
          'dateOfBirth',
          'claimsVersion',
          'socialLinks',
          'createdAt',
          'updatedAt',
        ];
        profile = Object.fromEntries(
          allowed.filter((k) => k in safe).map((k) => [k, (safe as any)[k]])
        );
      }
    }

    const hasExplicit = (profile as any)?.isProfileComplete === true;
    const dob = (profile as any)?.dob ?? (profile as any)?.dateOfBirth ?? null;
    const heuristic =
      Boolean(dob) &&
      Boolean((profile as any)?.city) &&
      Boolean((profile as any)?.state) &&
      Boolean((profile as any)?.country);
    const profileComplete = Boolean(hasExplicit || heuristic);

    const anyDecoded = decoded as any;
    const roles = Array.isArray(anyDecoded?.roles) ? (anyDecoded.roles as string[]) : undefined;
    const signInProvider = anyDecoded?.firebase?.sign_in_provider ?? null;

    const user = {
      uid,
      userId: userId ?? null,
      email: decoded.email ?? null,
      emailVerified: Boolean(anyDecoded?.email_verified),
      signInProvider,
      roles,
    };

    return NextResponse.json(
      { success: true, authenticated: true, user, profile, profileComplete, sessionSynced: true },
      { status: 200, headers: cacheOff() }
    );
  } catch (err: any) {
    console.error('[/api/auth/sync] error:', err?.message || err);
    return NextResponse.json(
      { success: false, authenticated: false, message: 'Internal error.' },
      { status: 500, headers: cacheOff() }
    );
  }
}
