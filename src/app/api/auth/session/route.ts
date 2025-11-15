// src/app/api/auth/session/route.ts
import { NextResponse, type NextRequest } from 'next/server';
import { getFirebaseAdmin, ensureAdminReady } from '@/lib/firebase-admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

/* ---------------- headers ---------------- */
function cacheOff() {
  return {
    'Cache-Control': 'no-store' as const,
    Pragma: 'no-cache' as const,
    Expires: '0' as const,
    Vary: 'Cookie' as const,
  };
}

/* ---------------- helpers ---------------- */

function getBearer(req: NextRequest): string | null {
  const h = req.headers.get('authorization') || req.headers.get('Authorization') || '';
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m?.[1]?.trim() ?? null;
}

/** Name used for the session cookie. */
function getCookieName(): string {
  const explicit = process.env.SESSION_COOKIE_NAME?.trim();
  if (explicit && explicit.length > 0) return explicit;
  // default to __Host-session (host-only, secure, path=/)
  return '__Host-session';
}

/** Try to read a session cookie from the request. */
function readSessionCookieFromRequest(
  req: NextRequest
): { name: string; value: string } | null {
  const jar = req.cookies;
  const candidates = [
    getCookieName(),
    '__Host-session',
    'session',
    '__session', // legacy Firebase hosting
  ];
  for (const name of candidates) {
    const v = jar.get(name)?.value;
    if (v) return { name, value: v };
  }
  return null;
}

function getExpiresInMs() {
  const days = Math.min(
    Math.max(parseInt(process.env.SESSION_TTL_DAYS || '5', 10) || 5, 1),
    14
  );
  return days * 24 * 60 * 60 * 1000;
}

/* ---------------- handlers ---------------- */

/**
 * POST
 * Takes an ID token (Authorization: Bearer <token> OR body { idToken }),
 * creates a Firebase session cookie, sets it on the response.
 */
export async function POST(request: NextRequest) {
  try {
    console.log('[auth/session] POST: ensureAdminReady:start');
    await ensureAdminReady();
    console.log('[auth/session] POST: ensureAdminReady:ok');

    const { adminAuth } = getFirebaseAdmin();

    let idToken = getBearer(request);
    if (!idToken) {
      try {
        const body = await request.json();
        if (body && typeof body.idToken === 'string') {
          idToken = body.idToken.trim();
        }
      } catch {
        // ignore JSON parse errors; we'll fail below if idToken is still missing
      }
    }

    if (!idToken) {
      console.warn('[auth/session] POST: missing idToken');
      return NextResponse.json(
        { success: false, code: 'MISSING_ID_TOKEN', message: 'ID token is required.' },
        { status: 400, headers: cacheOff() }
      );
    }

    // Verify the ID token (no revocation check here; this is a fresh sign-in)
    let decoded;
    try {
      decoded = await adminAuth.verifyIdToken(idToken);
    } catch (err) {
      console.error('[auth/session] POST: verifyIdToken failed', err);
      return NextResponse.json(
        { success: false, code: 'INVALID_ID_TOKEN', message: 'INVALID_ID_TOKEN' },
        { status: 401, headers: cacheOff() }
      );
    }

    // Optional: enforce email verification at session-creation time
    const any = decoded as any;
    const emailVerified = Boolean(any.email_verified ?? decoded.email_verified);
    if (!emailVerified) {
      console.warn('[auth/session] POST: EMAIL_NOT_VERIFIED for uid', decoded.uid);
      return NextResponse.json(
        { success: false, code: 'EMAIL_NOT_VERIFIED', message: 'EMAIL_NOT_VERIFIED' },
        { status: 401, headers: cacheOff() }
      );
    }

    const expiresInMs = getExpiresInMs();
    let sessionCookie: string;
    try {
      sessionCookie = await adminAuth.createSessionCookie(idToken, {
        expiresIn: expiresInMs,
      });
    } catch (err) {
      console.error('[auth/session] POST: createSessionCookie failed', err);
      return NextResponse.json(
        { success: false, code: 'CREATE_SESSION_FAILED', message: 'CREATE_SESSION_FAILED' },
        { status: 401, headers: cacheOff() }
      );
    }

    const name = getCookieName();
    const res = NextResponse.json(
      {
        success: true,
        uid: decoded.uid,
        message: 'Session cookie set.',
      },
      { status: 200, headers: cacheOff() }
    );

    // Clear any other legacy names to avoid duplicates
    const others = new Set<string>(['__Host-session', 'session', '__session', name]);
    others.delete(name);
    for (const n of others) {
      res.cookies.set({
        name: n,
        value: '',
        maxAge: 0,
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/',
      });
    }

    res.cookies.set({
      name,
      value: sessionCookie,
      maxAge: Math.floor(expiresInMs / 1000),
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/', // required for __Host- cookies
    });

    return res;
  } catch (error: any) {
    console.error('[auth/session] POST unexpected error:', error?.message || error);
    // IMPORTANT: return 401/400 style error, not 500, so Cloud Run doesn't show 500.
    return NextResponse.json(
      {
        success: false,
        code: 'CREATE_SESSION_FAILED',
        message: 'CREATE_SESSION_FAILED',
      },
      { status: 401, headers: cacheOff() }
    );
  }
}

/**
 * GET
 * Verifies the session cookie and returns decoded user info.
 * (Profile completeness is intentionally *not* checked here anymore to
 * keep this endpoint independent of Firestore.)
 */
export async function GET(request: NextRequest) {
  try {
    console.log('[auth/session] GET: ensureAdminReady:start');
    await ensureAdminReady();
    console.log('[auth/session] GET: ensureAdminReady:ok');

    const { adminAuth } = getFirebaseAdmin();

    const found = readSessionCookieFromRequest(request);
    if (!found?.value) {
      return NextResponse.json(
        { authenticated: false },
        { status: 401, headers: cacheOff() }
      );
    }

    let decoded;
    try {
      // Revocation-aware verification for an existing session
      decoded = await adminAuth.verifySessionCookie(found.value, true);
    } catch (err) {
      console.error('[auth/session] GET: verifySessionCookie failed', err);
      return NextResponse.json(
        { authenticated: false },
        { status: 401, headers: cacheOff() }
      );
    }

    const any = decoded as any;
    const uid: string = decoded.uid;
    const email: string | undefined = decoded.email ?? undefined;
    const emailVerified = Boolean(any.email_verified ?? decoded.email_verified);
    const provider: string | null = any.firebase?.sign_in_provider ?? null;

    return NextResponse.json(
      {
        authenticated: true,
        uid,
        email,
        emailVerified,
        // keep shape similar to before so useAuth etc. don't crash
        user: {
          uid,
          userId: uid,
          email: email ?? null,
          emailVerified,
          signInProvider: provider,
          profileComplete: false, // TODO: compute via separate profile endpoint if needed
        },
      },
      { status: 200, headers: cacheOff() }
    );
  } catch (error: any) {
    console.error('[auth/session] GET unexpected error:', error?.message || error);
    return NextResponse.json(
      { authenticated: false },
      { status: 401, headers: cacheOff() }
    );
  }
}

/**
 * HEAD
 * Ultra-cheap probe: 204 if authenticated, 401 otherwise.
 */
export async function HEAD(request: NextRequest) {
  try {
    await ensureAdminReady();
    const { adminAuth } = getFirebaseAdmin();

    const found = readSessionCookieFromRequest(request);
    if (!found?.value) {
      return new NextResponse(null, { status: 401, headers: cacheOff() });
    }
    await adminAuth.verifySessionCookie(found.value, true);
    return new NextResponse(null, { status: 204, headers: cacheOff() });
  } catch (error: any) {
    console.error('[auth/session] HEAD error:', error?.message || error);
    return new NextResponse(null, { status: 401, headers: cacheOff() });
  }
}

/**
 * DELETE
 * Clears the session cookie(s) (server-side logout).
 * Best-effort: never 500s.
 */
export async function DELETE() {
  const res = NextResponse.json(
    { success: true, message: 'Session cleared.' },
    { status: 200, headers: cacheOff() }
  );

  try {
    const names = new Set<string>([
      getCookieName(),
      '__Host-session',
      'session',
      '__session',
    ]);

    for (const n of names) {
      res.cookies.set({
        name: n,
        value: '',
        maxAge: 0,
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/',
      });
    }
  } catch (error: any) {
    console.error(
      '[auth/session] DELETE internal error while clearing cookies:',
      error?.message || error
    );
  }

  return res;
}
