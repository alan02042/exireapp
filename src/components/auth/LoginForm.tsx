// src/components/auth/LoginForm.tsx
/* eslint-disable tailwindcss/classnames-order */
'use client';

import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState, useEffect } from "react";
import { useRouter } from 'next/navigation';
import Link from "next/link";
import { useAuth } from "@/lib/auth";
import { auth } from '@/lib/firebase';
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  AlertTriangle,
  Eye,
  EyeOff,
  CheckCircle,
  Loader2,
} from "lucide-react";
import { Icons } from "@/components/ui/icons";
import { mapAuthError } from '@/lib/auth-errors';
import { prefetchSafe } from "@/lib/prefetch-safe";

const formSchema = z.object({
  email: z.string().email("Please enter a valid email address."),
  password: z.string().min(1, "Password is required."),
});

/* ---------------- helpers ---------------- */

type SessionResponse =
  | { success: true; uid: string; userId?: string | null; emailVerified?: boolean }
  | { success: false; message?: string };

function isAbsExt(url: string) {
  return url.startsWith('http://') || url.startsWith('https://') || url.startsWith('//');
}

function readNextOrRedirectUrl(): string | null {
  const sp = new URLSearchParams(window.location.search);
  return sp.get('next') || sp.get('redirectUrl');
}

function sanitizeNext(next: string | null | undefined): string | null {
  if (!next) return null;
  if (isAbsExt(next)) return null;
  if (!next.startsWith('/')) return null;
  if (next.startsWith('/auth/')) return null;
  return next;
}

/** Mint the session cookie on server, verify it, and set cookies. */
async function mintSessionCookie() {
  const u = auth.currentUser;
  if (!u) {
    const e: any = new Error('NO_CLIENT_USER');
    e.code = 'auth/no-current-user';
    throw e;
  }

  await u.reload();
  if (!u.emailVerified) {
    const e: any = new Error('EMAIL_NOT_VERIFIED');
    e.code = 'EMAIL_NOT_VERIFIED';
    throw e;
  }

  const idToken = await u.getIdToken(true);
  const res = await fetch('/api/auth/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    cache: 'no-store',
    body: JSON.stringify({ idToken }),
  });

  let json: SessionResponse | null = null;
  try {
    json = (await res.json()) as SessionResponse;
  } catch {}

  if (!res.ok) {
    const code = (json as any)?.message || (json as any)?.error || 'CREATE_SESSION_FAILED';
    const e: any = new Error(typeof code === 'string' ? code : 'CREATE_SESSION_FAILED');
    e.code = code;
    throw e;
  }

  // Optional sanity probe
  try {
    const verify = await fetch('/api/auth/session', { credentials: 'include', cache: 'no-store' });
    if (!verify.ok) console.warn('[mintSessionCookie] /api/auth/session returned', verify.status);
  } catch (e) {
    console.warn('[mintSessionCookie] verify probe failed:', e);
  }
}

/* ---------------- component ---------------- */

type LoginFormProps = {
  verified?: boolean;
  next?: string | null;
};

export function LoginForm({ verified, next: propNext }: LoginFormProps) {
  const { signInWithGoogle, signIn } = useAuth();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    // Clean up a stale redirect to forgot-password (avoids loops)
    const url = new URL(window.location.href);
    if (url.searchParams.get('redirectUrl') === '/auth/forgot-password') {
      url.searchParams.delete('redirectUrl');
      window.history.replaceState({}, '', url.toString());
    }
  }, []);

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: { email: '', password: '' },
  });

  const routeAfterLogin = async () => {
    const candidate = propNext ?? readNextOrRedirectUrl();
    const safeNext = sanitizeNext(candidate) ?? '/feed';
    // ✅ use connection-aware, throttled prefetch
    prefetchSafe(router, safeNext, 250);
    router.replace(safeNext);
  };

  /* ---------------- handlers ---------------- */

  const onSubmit = async (values: z.infer<typeof formSchema>) => {
    setError(null);
    setIsSubmitting(true);
    try {
      const result = await signIn(values.email, values.password);

      if (!result.success) {
        if (result.reason === 'EMAIL_NOT_VERIFIED') {
          const sp = new URLSearchParams(window.location.search);
          const redirectUrl = sp.get('next') || sp.get('redirectUrl') || '/feed';
          router.replace(
            `/auth/verify-email?email=${encodeURIComponent(values.email)}&redirectUrl=${encodeURIComponent(redirectUrl)}`
          );
          return;
        }
        const code = (result as any).code ?? (result as any).errorCode ?? 'auth/unknown';
        setError(
          mapAuthError(code).message ??
            (result.message || "Login failed. Please check your credentials and try again.")
        );
        return;
      }

      await mintSessionCookie();
      await routeAfterLogin();
    } catch (err: any) {
      const code = String(err?.code || err?.message || '').toUpperCase();

      if (code.includes('EMAIL_NOT_VERIFIED')) {
        const sp = new URLSearchParams(window.location.search);
        const redirectUrl = sp.get('next') || sp.get('redirectUrl') || '/feed';
        router.replace(
          `/auth/verify-email?email=${encodeURIComponent(values.email)}&redirectUrl=${encodeURIComponent(redirectUrl)}`
        );
        return;
      }

      if (code.includes('CREATE_SESSION_FAILED')) {
        setError(
          'Failed to create a secure session. Please try again or refresh the page. ' +
            'If this persists, ensure the Firebase Admin SDK project matches your frontend project.'
        );
        return;
      }

      setError(
        mapAuthError(err?.code ?? err?.message ?? 'auth/unknown').message ??
          'An unknown error occurred.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const onGoogle = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setError(null);

    try {
      const result = await signInWithGoogle();
      if (!result.success) {
        const code = (result as any).code ?? (result as any).errorCode ?? 'auth/unknown';
        setError(mapAuthError(code).message ?? 'Google sign-in failed.');
        return;
      }

      await auth.currentUser?.reload();
      if (!auth.currentUser?.emailVerified) {
        const sp = new URLSearchParams(window.location.search);
        const redirectUrl = sp.get('next') || sp.get('redirectUrl') || '/feed';
        router.replace(
          `/auth/verify-email?email=${encodeURIComponent(auth.currentUser?.email || '')}&redirectUrl=${encodeURIComponent(redirectUrl)}`
        );
        return;
      }

      await mintSessionCookie();
      await routeAfterLogin();
    } catch (err: any) {
      const code = String(err?.code || err?.message || '').toUpperCase();

      if (code.includes('EMAIL_NOT_VERIFIED')) {
        const sp = new URLSearchParams(window.location.search);
        const redirectUrl = sp.get('next') || sp.get('redirectUrl') || '/feed';
        router.replace(
          `/auth/verify-email?email=${encodeURIComponent(auth.currentUser?.email || '')}&redirectUrl=${encodeURIComponent(redirectUrl)}`
        );
        return;
      }

      if (code.includes('CREATE_SESSION_FAILED')) {
        setError(
          'Failed to create a secure session. Please try again or refresh the page. ' +
            'If this persists, check the Firebase project configuration.'
        );
        return;
      }

      setError(mapAuthError(err?.code ?? 'auth/unknown').message ?? 'Google sign-in failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  /* ---------------- render ---------------- */

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        {verified && (
          <div className="flex items-center gap-2 rounded-[12px] border border-green-200/80 bg-green-100/80 p-3 text-sm text-green-700">
            <CheckCircle className="size-4" />
            <span>You may now log in.</span>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-3 rounded-[12px] border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 size-5 shrink-0" />
            <div>
              <p className="font-semibold">Login Error</p>
              <span>{error}</span>
            </div>
          </div>
        )}

        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Email address</FormLabel>
              <FormControl>
                <Input
                  type="email"
                  placeholder="you@example.com"
                  disabled={isSubmitting}
                  className="rounded-[12px]"
                  autoComplete="email"
                  inputMode="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="password"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Password</FormLabel>
              <div className="relative">
                <FormControl>
                  <Input
                    type={showPassword ? "text" : "password"}
                    placeholder="••••••••"
                    disabled={isSubmitting}
                    className="rounded-[12px] pr-10"
                    autoComplete="current-password"
                    {...field}
                  />
                </FormControl>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="absolute right-1 top-1/2 -translate-y-1/2 size-7 rounded-[12px]"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  <span className="sr-only">{showPassword ? "Hide password" : "Show password"}</span>
                </Button>
              </div>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="flex items-center justify-center">
          <Link href="/auth/forgot-password">
            <Button variant="link" className="h-auto px-0" type="button">
              Forgot password?
            </Button>
          </Link>
        </div>

        <Button type="submit" className="w-full rounded-[12px]" disabled={isSubmitting}>
          {isSubmitting ? (<><Loader2 className="mr-2 size-4 animate-spin" /> Logging in...</>) : ("Login")}
        </Button>

        <div className="relative my-6">
          <div className="absolute inset-0 flex items-center">
            <span className="w-full border-t" />
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-card px-2 text-muted-foreground">Or continue with</span>
          </div>
        </div>

        <Button
          variant="outline"
          className="w-full rounded-[12px]"
          type="button"
          aria-label="Sign in with Google"
          onClick={onGoogle}
          disabled={isSubmitting}
        >
          <Icons.google className="mr-2 size-4" />
          Google
        </Button>
      </form>
    </Form>
  );
}
