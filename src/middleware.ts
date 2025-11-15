// middleware.ts
import { NextResponse, type NextRequest } from 'next/server';

/* ---------- cheap probe (HEAD) ---------- */
async function headIsAuthed(req: NextRequest): Promise<boolean> {
  const url = new URL('/api/auth/session', req.url);
  try {
    const r = await fetch(url, {
      method: 'HEAD',
      headers: { cookie: req.headers.get('cookie') ?? '' },
      cache: 'no-store',
      credentials: 'include',
    });
    return r.status === 204;
  } catch {
    return false;
  }
}

/* ---------- helpers ---------- */
function sanitizeNext(raw: string | null): string | null {
  if (!raw) return null;
  if (raw.startsWith('http://') || raw.startsWith('https://') || raw.startsWith('//')) return null;
  if (!raw.startsWith('/')) return null;
  return raw;
}

function isAssetPath(p: string) {
  return (
    p.startsWith('/_next/') ||
    p.startsWith('/favicon') ||
    p.startsWith('/icons') ||
    p.startsWith('/images') ||
    p.startsWith('/fonts') ||
    p === '/robots.txt' ||
    p === '/sitemap.xml' ||
    /\.(?:ico|png|jpg|jpeg|gif|svg|webp|avif|mp4|webm|css|js|mjs|map|txt|xml)$/i.test(p)
  );
}

/* ---------- route policy ----------
   - Public:      /auth/* (login/signup/verify/create-profile/etc.)
   - Protected:   everything else
   - Middleware checks anonymous vs authenticated.
------------------------------------ */

const AUTH_PUBLIC_PREFIX = '/auth/';
const AUTH_ALWAYS_ALLOWED = new Set<string>([
  '/auth/verify-email',
  '/auth/create-profile',
]);

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  // Pass through assets, API routes, and preflight
  if (req.method === 'OPTIONS' || isAssetPath(pathname) || pathname.startsWith('/api/')) {
    return NextResponse.next();
  }

  const isAuthPage = pathname.startsWith(AUTH_PUBLIC_PREFIX);
  const authed = await headIsAuthed(req);

  // ----- App "entry" behavior on "/" -----
  if (pathname === '/') {
    const url = req.nextUrl.clone();
    url.pathname = authed ? '/feed' : '/auth/login';
    return NextResponse.redirect(url);
  }

  // ----- Auth pages -----
  if (isAuthPage) {
    // If already logged in, keep them out of most auth pages
    if (authed && !AUTH_ALWAYS_ALLOWED.has(pathname)) {
      const url = req.nextUrl.clone();
      url.pathname = '/feed';
      return NextResponse.redirect(url);
    }
    // Anonymous users may access auth pages
    return NextResponse.next();
  }

  // ----- Protected pages: require authentication -----
  if (!authed) {
    const loginUrl = new URL('/auth/login', req.url);
    const safePath = pathname.startsWith('/') ? pathname + (search || '') : '/';
    const safeNext = sanitizeNext(safePath) ?? '/feed';
    loginUrl.searchParams.set('next', safeNext);
    return NextResponse.redirect(loginUrl);
  }

  // Authenticated → allow (email/profile gating happens in client guards)
  return NextResponse.next();
}

/* strict matcher to avoid assets/chunks */
export const config = {
  matcher: [
    '/((?!_next/|api/|favicon.ico|icons/|images/|fonts/robots.txt|sitemap.xml|.*\\.(?:ico|png|jpg|jpeg|gif|svg|webp|avif|mp4|webm|css|js|mjs|map|txt|xml)$).*)',
  ],
};
