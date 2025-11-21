// src/components/auth/ProfileCompletionGuard.tsx
/* eslint-disable tailwindcss/classnames-order */
'use client';

import { useEffect, useMemo } from 'react';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { isProfileComplete } from '@/lib/utils';
import { useOneShotNav } from '@/hooks/useOneShotNav';

/* ------------------------ loading skeleton ------------------------ */
function LoadingScreen() {
  return (
    <div
      className="flex min-h-dvh flex-col items-center justify-center p-4 text-center bg-background"
      role="status"
      aria-busy="true"
    >
      <Loader2 className="size-8 animate-spin text-primary" />
      <h2 className="mt-4 text-xl font-semibold">Loading...</h2>
    </div>
  );
}

/* ------------------------ helper: flatten /auth/create-profile nesting ------------------------ */
function unwrapCreateProfileNext(raw: string | null | undefined, baseOrigin?: string): string {
  let next = typeof raw === 'string' && raw.startsWith('/') ? raw : '/feed';
  for (let i = 0; i < 5; i++) {
    if (!next.startsWith('/auth/create-profile')) break;
    try {
      const u = new URL(
        next,
        baseOrigin || (typeof window !== 'undefined' ? window.location.origin : 'http://local')
      );
      // Accept both ?next= and ?redirectUrl=
      const inner = u.searchParams.get('next') || u.searchParams.get('redirectUrl');
      if (!inner || !inner.startsWith('/')) {
        next = '/feed';
        break;
      }
      next = inner;
    } catch {
      next = '/feed';
      break;
    }
  }
  return next;
}

type GuardProps = {
  children: React.ReactNode;
  /** If true, redirect unauthenticated users to /auth/login */
  requireAuth?: boolean;
  /** If true, redirect signed-in but incomplete profiles to /auth/create-profile */
  requireCompleteProfile?: boolean;
};

/* ------------------------ main guard ------------------------ */
export function ProfileCompletionGuard({
  children,
  requireAuth = true,
  requireCompleteProfile = true,
}: GuardProps) {
  const { loading, authReady, user, currentUser } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const navOnce = useOneShotNav();

  const searchString = searchParams?.toString() ?? '';
  const email = user?.email ?? '';
  const verified = !!user?.emailVerified;

  const isAuthPending = !authReady || loading;

  // Compute "complete" once from currentUser; if you have a boolean field prefer it
  const complete = useMemo<boolean>(() => {
    if (!currentUser) return false;
    if (currentUser.isProfileComplete === true) return true;
    return isProfileComplete(currentUser);
  }, [currentUser]);

  // Build the raw "next" from current path + query, then unwrap nested create-profile loops
  const intendedNext = useMemo(() => {
    const raw = pathname + (searchString ? `?${searchString}` : '');
    return unwrapCreateProfileNext(raw);
  }, [pathname, searchString]);

  // Derive a single redirect target from stable primitives
  const redirectTo = useMemo<string | null>(() => {
    // While auth is still resolving, don't decide redirects yet
    if (isAuthPending) return null;

    // If this guard ever wraps /auth/create-profile (usually it won't), don't interfere.
    if (pathname === '/auth/create-profile') return null;

    // 1) Require sign-in
    if (requireAuth && !user) {
      return `/auth/login?next=${encodeURIComponent(intendedNext)}`;
    }

    // If not requiring auth and no user → allow
    if (!user) return null;

    // 2) Require email verification (let verify-email send them back via redirectUrl)
    if (!verified && pathname !== '/auth/verify-email') {
      return `/auth/verify-email?email=${encodeURIComponent(
        email
      )}&redirectUrl=${encodeURIComponent(intendedNext)}`;
    }

    // 3) Require profile completion
    if (requireCompleteProfile && verified && !complete && pathname !== '/auth/create-profile') {
      return `/auth/create-profile?next=${encodeURIComponent(intendedNext)}`;
    }

    // 4) (Defensive) If somehow on create-profile but already complete, unwrap & go on
    if (pathname === '/auth/create-profile' && complete) {
      return intendedNext;
    }

    return null;
  }, [
    isAuthPending,
    pathname,
    requireAuth,
    requireCompleteProfile,
    verified,
    complete,
    email,
    user,
    intendedNext,
  ]);

  // 🔑 Perform navigation in an effect (no side-effects during render)
  useEffect(() => {
    if (isAuthPending) return;
    if (!redirectTo) return;
    navOnce(() => router.replace(redirectTo));
  }, [isAuthPending, redirectTo, navOnce, router]);

  // While auth state is unknown, gate rendering (no redirects UI-wise)
  if (isAuthPending) return <LoadingScreen />;

  // Keep render pure while a redirect is pending
  if (redirectTo) return null;

  return <>{children}</>;
}
