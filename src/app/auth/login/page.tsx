// src/app/auth/login/page.tsx
'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { LoginForm } from '@/components/auth/LoginForm';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import Link from 'next/link';
import { LogIn, CheckCircle } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { prefetchSafe } from '@/lib/prefetch-safe';

// No caching: always render fresh
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

/** Prevent open-redirects. Only allow same-origin, absolute-path routes. */
function sanitizeNextParam(next: string | null): string | null {
  if (!next) return null;
  if (next.startsWith('http://') || next.startsWith('https://') || next.startsWith('//')) return null;
  if (!next.startsWith('/')) return null;
  if (next.startsWith('/auth/')) return null;
  return next;
}

function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, authReady } = useAuth();
  const redirectedRef = useRef(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  // Raw params
  const verifiedRaw = searchParams?.get('verified') ?? null; // legacy: from verify-email
  const profileRaw  = searchParams?.get('profile') ?? null;  // new: after create-profile
  const nextRaw     = searchParams?.get('next') ?? null;

  // Derived + sanitized
  const { verified, profileCreated, safeNext } = useMemo(() => {
    const v = verifiedRaw === 'true' || verifiedRaw === '1';
    const p = (profileRaw || '').toLowerCase() === 'created';
    const s = sanitizeNextParam(nextRaw);
    return { verified: v, profileCreated: p, safeNext: s };
  }, [verifiedRaw, profileRaw, nextRaw]);

  // Prefetch likely destinations (throttled & connection-aware)
  useEffect(() => {
    // If a safeNext exists, it’s the highest-probability target.
    if (safeNext) prefetchSafe(router, safeNext, 1200);

    // Otherwise, /feed is the default post-login target.
    if (!safeNext) prefetchSafe(router, '/feed', 1500);

    // Users sometimes bounce to create-profile from here.
    prefetchSafe(router, '/auth/create-profile', 1800);
  }, [router, safeNext]);

  // If already authenticated, go to safeNext or /feed (one-shot)
  useEffect(() => {
    if (redirectedRef.current) return;
    if (!authReady || !mounted) return;
    if (user) {
      redirectedRef.current = true;
      router.replace(safeNext || '/feed');
    }
  }, [authReady, user, router, safeNext, mounted]);

  if (!mounted) {
    return (
      <div className="flex min-h-screen items-center justify-center text-muted-foreground">
        Loading…
      </div>
    );
  }

  return (
    <Card className="w-full max-w-sm">
      <CardHeader className="text-center">
        <LogIn className="mx-auto mb-2 h-12 w-12 text-primary" />
        <CardTitle className="font-headline text-2xl">Welcome back!</CardTitle>
        <CardDescription>Sign in to continue to your account.</CardDescription>

        {profileCreated && (
          <p className="mt-3 flex items-center justify-center gap-2 rounded-md bg-blue-50 px-3 py-2 text-sm text-blue-700">
            <CheckCircle className="h-4 w-4" />
            Profile created — please sign in to continue.
          </p>
        )}

        {!profileCreated && verified && (
          <p className="mt-3 flex items-center justify-center gap-2 rounded-md bg-green-50 px-3 py-2 text-sm text-green-700">
            <CheckCircle className="h-4 w-4" />
            Email verified — please sign in to continue.
          </p>
        )}
      </CardHeader>

      <CardContent>
        <LoginForm verified={verified || profileCreated} next={safeNext ?? undefined} />
        <div className="mt-4 text-center text-sm">
          Don&apos;t have an account?{' '}
          <Link href="/auth/signup" prefetch={false} className="text-primary hover:underline">
            Sign up
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}

export default function LoginPage() {
  return (
    <div className="min-h-screen flex items-center justify-center px-4">
      <Suspense
        fallback={
          <div role="status" aria-busy="true" className="text-sm text-muted-foreground">
            Loading…
          </div>
        }
      >
        <LoginPageContent />
      </Suspense>
    </div>
  );
}
