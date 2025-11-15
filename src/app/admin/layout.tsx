// src/app/admin/layout.tsx
import { ReactNode } from 'react';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import AppLayout from '@/components/layout/AppLayout';
import { adminAuth } from '@/lib/firebase-admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Accept all likely cookie names across envs/migrations. */
function readSessionCookie(): string | null {
  const jar = cookies();
  const explicit = process.env.SESSION_COOKIE_NAME?.trim();
  const names = explicit ? [explicit, '__Host-session', 'session'] : ['__Host-session', 'session'];
  for (const n of names) {
    const v = jar.get(n)?.value;
    if (v) return v;
  }
  return null;
}

/** Best-effort original request path (with query) for ?next=. */
function requestedPath(): string {
  const h = headers();
  const xfUri = h.get('x-forwarded-uri');
  if (xfUri && xfUri.startsWith('/')) return xfUri;
  const invoke = h.get('x-invoke-path');
  if (invoke && invoke.startsWith('/')) return invoke;
  const matched = h.get('x-matched-path');
  if (matched && matched.startsWith('/')) return matched;
  return '/admin';
}

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const session = readSessionCookie();
  const next = requestedPath();

  if (!session) redirect(`/auth/login?next=${encodeURIComponent(next)}`);

  // Revocation-aware verification
  const decoded = await adminAuth.verifySessionCookie(session, true).catch(() => null);
  if (!decoded) redirect(`/auth/login?next=${encodeURIComponent(next)}`);

  const any = decoded as any;
  const roles: string[] | undefined = Array.isArray(any?.roles) ? any.roles : undefined;
  const isAdmin = any?.admin === true || roles?.includes('admin');

  if (!isAdmin) redirect('/');

  return <AppLayout>{children}</AppLayout>;
}
