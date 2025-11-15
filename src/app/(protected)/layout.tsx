// src/app/(protected)/layout.tsx
import { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { headers, cookies } from 'next/headers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type SessionUser = {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  signInProvider: string | null;
  profileComplete?: boolean; // convenience copy; source of truth is top-level response field
};

/** Build absolute origin (works behind proxies/load balancers) */
function currentOrigin(): string {
  const h = headers();
  const proto = (h.get('x-forwarded-proto') || 'https').split(',')[0].trim();
  const host  = (h.get('x-forwarded-host')  || h.get('host') || '').split(',')[0].trim();
  return `${proto}://${host}`;
}

/**
 * Minimal, robust session check against /api/auth/session.
 * Returns user facts or null.
 */
async function getSessionUser(): Promise<SessionUser | null> {
  const jar = cookies().getAll();
  const cookieHeader = jar.length
    ? jar.map(c => `${c.name}=${encodeURIComponent(c.value)}`).join('; ')
    : undefined;

  try {
    const res = await fetch(`${currentOrigin()}/api/auth/session`, {
      method: 'GET',
      cache: 'no-store',
      headers: cookieHeader ? { Cookie: cookieHeader } : undefined,
    });
    if (!res.ok) return null;

    const data = await res.json().catch(() => null);
    const u = data?.user;

    if (!data?.authenticated || !u?.uid) return null;

    // NOTE: profileComplete comes from TOP-LEVEL in /api/auth/session
    const topLevelProfileComplete: boolean = !!data?.profileComplete;

    return {
      uid: u.uid,
      email: u.email ?? null,
      emailVerified: !!u.emailVerified,
      signInProvider: u.signInProvider ?? null,
      profileComplete: topLevelProfileComplete,
    };
  } catch {
    return null;
  }
}

/** Try to preserve the originally requested path (with query) for ?next=/ redirectUrl= */
function requestedPath(): string {
  const h = headers();
  const xfUri = h.get('x-forwarded-uri');
  if (xfUri && xfUri.startsWith('/')) return xfUri;

  const invoke = h.get('x-invoke-path');
  if (invoke && invoke.startsWith('/')) return invoke;

  const matched = h.get('x-matched-path');
  if (matched && matched.startsWith('/')) return matched;

  return '/';
}

/** Same-origin absolute paths only; avoid /auth/* to prevent loops */
function sanitizeNext(raw: string): string {
  if (!raw || typeof raw !== 'string') return '/feed';
  if (!raw.startsWith('/')) return '/feed';
  if (raw.startsWith('/auth/')) return '/feed';
  return raw;
}

export default async function ProtectedLayout({ children }: { children: ReactNode }) {
  // Middleware handles anon gating; this is a belt-and-suspenders SSR gate for verified/complete.
  const user = await getSessionUser();
  const wanted = sanitizeNext(requestedPath());

  // 1) Not signed in → Login
  if (!user?.uid) {
    redirect(`/auth/login?next=${encodeURIComponent(wanted)}`);
  }

  // 2) Signed in but not verified → Verify Email (use redirectUrl)
  if (!user.emailVerified) {
    const email = encodeURIComponent(user.email ?? '');
    redirect(`/auth/verify-email?email=${email}&redirectUrl=${encodeURIComponent(wanted)}`);
  }

  // 3) Verified but profile incomplete → Create Profile
  if (!user.profileComplete) {
    redirect(`/auth/create-profile?next=${encodeURIComponent(wanted)}`);
  }

  // 4) All good
  return <>{children}</>;
}
