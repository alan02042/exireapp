// src/app/api/auth/session/signout/route.ts
import { NextResponse, type NextRequest } from 'next/server';
import { cookies } from 'next/headers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

/* ---------------- headers ---------------- */
function cacheOff() {
  return { 'Cache-Control': 'no-store' as const, Vary: 'Cookie' as const };
}

/* ---------------- helpers ---------------- */
/** Use Domain only in production. Dev omits Domain so we can use __Host- semantics. */
function getCookieDomain(): string | undefined {
  if (process.env.NODE_ENV !== 'production') return undefined;
  const d = process.env.COOKIE_DOMAIN?.trim();
  return d || undefined;
}

/** All names we might have set across environments/migrations. */
function cookieNamesToClear(): Set<string> {
  const explicit = process.env.SESSION_COOKIE_NAME?.trim();
  return new Set<string>([
    ...(explicit ? [explicit] : []),
    '__Host-session',
    'session',
    '__session', // legacy Firebase hosting default
  ]);
}

/** Clear host-only and (if applicable) Domain variants of all session cookie names. */
function clearAllSessionCookies() {
  const jar = cookies();
  const domain = getCookieDomain();

  for (const name of cookieNamesToClear()) {
    // Host-only / __Host-variant
    jar.set({
      name,
      value: '',
      maxAge: 0,
      httpOnly: true,
      secure: true, // __Host- requires secure even in dev
      sameSite: 'lax',
      path: '/', // required for __Host-
    });

    // Domain variant (prod)
    if (domain) {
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
}

/** If a `next` URL param is present (or Accept prefers HTML), redirect; else JSON. */
function respondAfterSignout(req: NextRequest) {
  const next = req.nextUrl.searchParams.get('next');
  const acceptsHtml =
    (req.headers.get('accept') || '').includes('text/html') ||
    (req.headers.get('user-agent') || '').includes('Mozilla');

  // Prefer explicit `next`, else if browser-like Accept, go to /auth/login
  if (next || acceptsHtml) {
    const url = req.nextUrl.clone();
    url.pathname = next && next.startsWith('/') ? next : '/auth/login';
    url.search = ''; // drop original query
    return NextResponse.redirect(url, { headers: cacheOff() });
  }

  return NextResponse.json(
    { success: true, message: 'Logged out.' },
    { status: 200, headers: cacheOff() }
  );
}

/* ---------------- handlers ---------------- */
export async function POST(req: NextRequest) {
  clearAllSessionCookies();
  return respondAfterSignout(req);
}

export async function DELETE(req: NextRequest) {
  clearAllSessionCookies();
  return respondAfterSignout(req);
}

/** Optional convenience: allow GET so you can link to signout with a redirect. */
export async function GET(req: NextRequest) {
  clearAllSessionCookies();
  return respondAfterSignout(req);
}
