// src/app/api/auth/verify-session/route.ts
import { type NextRequest, NextResponse } from 'next/server';
import { getFirebaseAdmin, ensureAdminReady } from '@/lib/firebase-admin';
import type { DecodedIdToken } from 'firebase-admin/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

function cacheOff() {
  return {
    'Cache-Control': 'no-store' as const,
    Pragma: 'no-cache' as const,
    Expires: '0' as const,
    Vary: 'Cookie' as const,
  };
}

/** Accept both explicit and legacy cookie names. */
function cookieCandidates(): string[] {
  const explicit = process.env.SESSION_COOKIE_NAME?.trim();
  return explicit
    ? [explicit, '__Host-session', 'session', '__session']
    : ['__Host-session', 'session', '__session'];
}

function getSessionCookie(req: NextRequest): string | null {
  for (const name of cookieCandidates()) {
    const v = req.cookies.get(name)?.value;
    if (v) return v;
  }
  return null;
}

/**
 * GET: verify session cookie and return minimal auth facts.
 * Optional ?tolerant=true disables revocation check for lighter probes.
 */
export async function GET(req: NextRequest) {
  try {
    // Make health check non-fatal
    try {
      await ensureAdminReady();
    } catch (e) {
      console.warn('[/api/auth/verify-session] ensureAdminReady failed, continuing anyway:', e);
    }

    const { adminAuth } = getFirebaseAdmin();

    const sessionCookie = getSessionCookie(req);
    if (!sessionCookie) {
      return NextResponse.json(
        { authenticated: false, sessionValid: false },
        { status: 401, headers: cacheOff() }
      );
    }

    const tolerant = req.nextUrl.searchParams.get('tolerant') === 'true';
    const decoded: DecodedIdToken = await adminAuth.verifySessionCookie(
      sessionCookie,
      !tolerant
    );

    const anyDecoded = decoded as any;
    const roles = Array.isArray(anyDecoded?.roles)
      ? (anyDecoded.roles as string[])
      : undefined;

    const userId =
      typeof anyDecoded?.userId === 'string' && anyDecoded.userId.trim().length > 0
        ? (anyDecoded.userId as string)
        : decoded.uid;

    const user = {
      uid: decoded.uid,
      userId,
      email: decoded.email ?? null,
      emailVerified: Boolean(decoded.email_verified),
      signInProvider: decoded.firebase?.sign_in_provider ?? null,
      authTime: typeof decoded.auth_time === 'number' ? decoded.auth_time : null,
      roles,
    };

    return NextResponse.json(
      { authenticated: true, sessionValid: true, user },
      { status: 200, headers: cacheOff() }
    );
  } catch (error: any) {
    const msg =
      process.env.NODE_ENV === 'production'
        ? undefined
        : error?.message || error?.code || 'Invalid session cookie';

    if (process.env.NODE_ENV !== 'test') {
      console.error(
        '[verify-session] error:',
        error?.code || 'unknown',
        error?.message || error
      );
    }

    return NextResponse.json(
      { authenticated: false, sessionValid: false, message: msg },
      { status: 401, headers: cacheOff() }
    );
  }
}

/**
 * HEAD: ultra-cheap auth probe for middleware.
 * 204 = authenticated, 401 = not authenticated.
 * ?tolerant=true skips Firebase verification entirely for speed.
 */
export async function HEAD(req: NextRequest) {
  try {
    // Make health check non-fatal
    try {
      await ensureAdminReady();
    } catch (e) {
      console.warn('[/api/auth/verify-session] ensureAdminReady failed in HEAD, continuing anyway:', e);
    }

    const { adminAuth } = getFirebaseAdmin();

    const cookie = getSessionCookie(req);
    if (!cookie) {
      return new NextResponse(null, { status: 401, headers: cacheOff() });
    }

    const tolerant = req.nextUrl.searchParams.get('tolerant') === 'true';
    if (tolerant) {
      // Just check cookie presence (no Firebase roundtrip)
      return new NextResponse(null, { status: 204, headers: cacheOff() });
    }

    await adminAuth.verifySessionCookie(cookie, true);
    return new NextResponse(null, { status: 204, headers: cacheOff() });
  } catch {
    return new NextResponse(null, { status: 401, headers: cacheOff() });
  }
}
