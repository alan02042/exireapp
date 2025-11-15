// src/app/auth/verify-email/page.tsx
'use client';

import {
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
} from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { useToast } from '@/hooks/use-toast';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  AlertTriangle,
  CheckCircle,
  Loader2,
  LogIn,
  MailCheck,
} from 'lucide-react';
import { handleVerifyEmail } from '@/services/auth-service.client';
import { auth } from '@/lib/firebase';
import { useOneShotNav } from '@/hooks/useOneShotNav';
import { prefetchSafe } from '@/lib/prefetch-safe';

/* ---------------- helpers ---------------- */

/** Allow only same-origin absolute paths; block external and protocol-relative URLs. */
function sanitizeNext(next: string | null | undefined): string | null {
  if (!next) return null;
  if (next.startsWith('http://') || next.startsWith('https://') || next.startsWith('//')) return null;
  if (!next.startsWith('/')) return null;
  return next;
}

/** After verification, mint a server session so SSR/middleware see the user as authenticated. */
async function mintSessionCookieAfterVerification() {
  const u = auth.currentUser;
  if (!u) throw new Error('NO_CLIENT_USER');

  // Pull the latest emailVerified
  await u.reload();
  if (!u.emailVerified) throw new Error('EMAIL_NOT_VERIFIED');

  // Force a fresh JWT so middleware/APIs pick up latest claims
  const idToken = await u.getIdToken(true);

  const res = await fetch('/api/auth/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    cache: 'no-store',
    body: JSON.stringify({ idToken }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(body || 'SYNC_FAILED');
  }
}

/* ---------------- main content ---------------- */
function VerifyEmailContent() {
  const router = useRouter();
  const { toast } = useToast();
  const searchParams = useSearchParams();

  // ⬅️ pull refreshClaims so we can refresh any custom claims/context
  const { user, resendVerificationEmail, loading, refreshClaims } = useAuth();

  // NOTE: useOneShotNav returns a function that expects a callback (fn)
  const navOnce = useOneShotNav();

  const [status, setStatus] = useState<'waiting' | 'verifying' | 'success' | 'error'>('waiting');
  const [errorMessage, setErrorMessage] = useState('');
  const [isChecking, setIsChecking] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  const isVerifying = status === 'verifying';
  const verifyOnceRef = useRef<string | null>(null);
  const inFlightRef = useRef(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const emailFromUrl = searchParams.get('email') || undefined;
  const targetEmail = useMemo(
    () => user?.email ?? emailFromUrl ?? 'your email',
    [user?.email, emailFromUrl]
  );

  // Determine terminal "next" from redirectUrl or next; fallback to /feed
  const terminalNext = useMemo(() => {
    const raw = searchParams.get('redirectUrl') || searchParams.get('next');
    return sanitizeNext(raw) ?? '/feed';
  }, [searchParams]);

  /* ---------------- redirect helpers ---------------- */
  const goToCreateProfile = useCallback(() => {
    const dest = `/auth/create-profile?next=${encodeURIComponent(terminalNext)}&verified=1`;
    navOnce(() => router.replace(dest));
  }, [navOnce, router, terminalNext]);

  const goToLogin = useCallback(() => {
    const dest = `/auth/login?verified=1&next=${encodeURIComponent(terminalNext)}`;
    navOnce(() => router.replace(dest));
  }, [navOnce, router, terminalNext]);

  // Connection-aware prefetches (replaces raw router.prefetch)
  useEffect(() => {
    prefetchSafe(router, '/auth/create-profile', 600);
    prefetchSafe(router, '/auth/login', 900);
    prefetchSafe(router, terminalNext, 1200);
  }, [router, terminalNext]);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      verifyOnceRef.current = null;
      inFlightRef.current = false;
    };
  }, []);

  // If page is opened while already verified (e.g., refresh after clicking link)
  useEffect(() => {
    if (!loading && user?.emailVerified) {
      setStatus('success');
      (async () => {
        try {
          if (auth.currentUser) {
            await mintSessionCookieAfterVerification();
            await refreshClaims?.(); // ⬅️ sync app claims/context
            if (timeoutRef.current) clearTimeout(timeoutRef.current);
            timeoutRef.current = setTimeout(goToCreateProfile, 300);
          } else {
            // No client user — user likely opened link in a different session.
            if (timeoutRef.current) clearTimeout(timeoutRef.current);
            timeoutRef.current = setTimeout(goToLogin, 300);
          }
        } catch {
          // If minting fails for any reason, fall back to login (safe path)
          if (timeoutRef.current) clearTimeout(timeoutRef.current);
          timeoutRef.current = setTimeout(goToLogin, 300);
        }
      })();
    }
  }, [loading, user?.emailVerified, goToCreateProfile, goToLogin, refreshClaims]);

  // verification link handling
  const handleVerification = useCallback(
    async (actionCode: string) => {
      if (!actionCode || verifyOnceRef.current === actionCode || inFlightRef.current) return;
      verifyOnceRef.current = actionCode;
      inFlightRef.current = true;

      setStatus('verifying');
      const { success, message } = await handleVerifyEmail(actionCode);

      if (success) {
        try {
          await auth.currentUser?.reload();

          if (auth.currentUser) {
            // Ensure server-side session + fresh token/claims
            try {
              await mintSessionCookieAfterVerification();
              await refreshClaims?.();
            } catch {}
            setStatus('success');
            toast({
              title: 'Email Verified!',
              description: 'Taking you to complete your profile…',
            });
            if (timeoutRef.current) clearTimeout(timeoutRef.current);
            timeoutRef.current = setTimeout(goToCreateProfile, 300);
          } else {
            // Verified but not signed in on this tab
            setStatus('success');
            toast({
              title: 'Email Verified!',
              description: 'Please sign in to continue.',
            });
            if (timeoutRef.current) clearTimeout(timeoutRef.current);
            timeoutRef.current = setTimeout(goToLogin, 300);
          }
        } catch {
          // Fall back: if anything throws, go to login
          setStatus('success');
          if (timeoutRef.current) clearTimeout(timeoutRef.current);
          timeoutRef.current = setTimeout(goToLogin, 300);
        }
      } else {
        setErrorMessage(message || 'Verification link is invalid or expired.');
        setStatus('error');
      }
      inFlightRef.current = false;
    },
    [toast, goToCreateProfile, goToLogin, refreshClaims]
  );

  // Watch the URL for Firebase action parameters (verifyEmail + oobCode)
  const searchString = searchParams.toString();
  useEffect(() => {
    const mode = searchParams.get('mode');
    const actionCode = searchParams.get('oobCode');
    if (mode === 'verifyEmail' && actionCode) void handleVerification(actionCode);
  }, [searchString, handleVerification, searchParams]);

  // manual "I've Verified" check
  const handleCheckVerification = async () => {
    if (isChecking || isVerifying) return;
    setIsChecking(true);
    try {
      await auth.currentUser?.reload();
      const freshUser = auth.currentUser;
      if (freshUser?.emailVerified) {
        try {
          // Fresh server session + token + claims
          await mintSessionCookieAfterVerification();
          await refreshClaims?.();
          setStatus('success');
          toast({
            title: 'Verification Confirmed!',
            description: 'Let’s finish your profile…',
          });
          if (timeoutRef.current) clearTimeout(timeoutRef.current);
          timeoutRef.current = setTimeout(goToCreateProfile, 300);
        } catch {
          // If we can't mint a session, go to login
          setStatus('success');
          if (timeoutRef.current) clearTimeout(timeoutRef.current);
          timeoutRef.current = setTimeout(goToLogin, 300);
        }
      } else {
        toast({
          title: 'Not Yet Verified',
          description: 'Please click the link we sent to your email.',
          variant: 'destructive',
        });
      }
    } catch (error: any) {
      console.error('Error checking email verification:', error);
      toast({
        title: 'Error',
        description: error?.message || 'Something went wrong.',
        variant: 'destructive',
      });
    } finally {
      setIsChecking(false);
    }
  };

  // resend cooldown
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const handleResend = async () => {
    if (isResending || cooldown > 0 || isVerifying) return;

    // If no authenticated user, we cannot resend here (service needs current user)
    if (!user) {
      toast({
        title: 'You’re not signed in',
        description: 'Please sign in again to resend the verification email.',
        variant: 'destructive',
      });
      return;
    }

    setIsResending(true);
    try {
      await resendVerificationEmail();
      setCooldown(30);
      toast({
        title: 'Verification Email Sent!',
        description: `We sent a new link to ${targetEmail}.`,
      });
    } catch {
      toast({
        title: 'Error Sending Email',
        description: 'Please try again shortly.',
        variant: 'destructive',
      });
    } finally {
      setIsResending(false);
    }
  };

  /* ---------------- UI states ---------------- */
  if (loading)
    return (
      <Card className="w-full max-w-md text-center">
        <CardHeader>
          <Loader2 className="mx-auto h-12 w-12 animate-spin text-primary" />
          <CardTitle className="text-2xl font-headline mt-4">Loading...</CardTitle>
        </CardHeader>
      </Card>
    );

  if (isVerifying)
    return (
      <Card className="w-full max-w-md text-center">
        <CardHeader>
          <Loader2 className="mx-auto h-12 w-12 animate-spin text-primary" />
          <CardTitle className="text-2xl font-headline mt-4">Verifying...</CardTitle>
        </CardHeader>
      </Card>
    );

  if (status === 'success')
    return (
      <Card className="w-full max-w-md text-center">
        <CardHeader>
          <CheckCircle className="mx-auto h-12 w-12 text-green-600" />
          <CardTitle className="text-2xl font-headline">Email Verified!</CardTitle>
          <CardDescription>Redirecting to complete your profile…</CardDescription>
        </CardHeader>
        <CardContent>
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-primary" />
        </CardContent>
      </Card>
    );

  if (status === 'error')
    return (
      <Card className="w-full max-w-md text-center">
        <CardHeader>
          <AlertTriangle className="mx-auto h-12 w-12 text-destructive" />
          <CardTitle className="text-2xl font-headline">Verification Failed</CardTitle>
          <CardDescription>{errorMessage}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button onClick={() => router.replace('/auth/login')} className="w-full">
            <LogIn className="mr-2 h-4 w-4" /> Back to Login
          </Button>
        </CardContent>
      </Card>
    );

  // Default: waiting screen
  return (
    <Card className="w-full max-w-md text-center">
      <CardHeader>
        <MailCheck className="mx-auto h-12 w-12 text-primary" />
        <CardTitle className="mt-4 text-2xl font-headline">Verify Your Email</CardTitle>
        <CardDescription>
          {`We sent a verification link to ${targetEmail}. Click it, then return here.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 items-center">
        <Button onClick={handleCheckVerification} disabled={isChecking}>
          {isChecking ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <CheckCircle className="mr-2 h-4 w-4" />
          )}
          I’ve Verified — Check Again
        </Button>
        <Button
          variant="outline"
          onClick={handleResend}
          disabled={isResending || cooldown > 0 || !user}
        >
          {isResending ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <MailCheck className="mr-2 h-4 w-4" />
          )}
          {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend Email'}
        </Button>
      </CardContent>
    </Card>
  );
}

/* ---------------- outer wrapper ---------------- */
export default function VerifyEmailPage() {
  return (
    <div className="min-h-screen flex items-center justify-center">
      <Suspense
        fallback={
          <Card className="w-full max-w-md text-center">
            <CardHeader>
              <Loader2 className="mx-auto h-12 w-12 animate-spin text-primary" />
              <CardTitle className="text-2xl font-headline mt-4">Loading...</CardTitle>
            </CardHeader>
          </Card>
        }
      >
        <VerifyEmailContent />
      </Suspense>
    </div>
  );
}
