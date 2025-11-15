// src/lib/auth.tsx
'use client';

import {
  GoogleAuthProvider,
  signInWithPopup,
  setPersistence,
  browserLocalPersistence,
  onAuthStateChanged,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useRef,
  useMemo,
  type ReactNode,
} from 'react';
import { auth } from './firebase';
import { usePathname, useRouter } from 'next/navigation';
import { useToast } from '@/hooks/use-toast';
import type { UserProfile } from '@/types/user';
import type { Claims, Role } from '@/lib/auth-claims';
import { getUserProfile } from '@/lib/user-actions';
import { authService, signInWithEmail } from '@/services/auth-service.client';
import {
  getFirestore,
  doc,
  onSnapshot,
  type Unsubscribe,
  disableNetwork,
  enableNetwork,
  type FirestoreError,
} from 'firebase/firestore';

type SignInResult = {
  success: boolean;
  user?: UserProfile;
  reason?: 'EMAIL_NOT_VERIFIED' | 'INVALID_CREDENTIALS' | 'UNKNOWN_ERROR';
  message?: string;
};

interface AuthContextType {
  user: User | null;
  currentUser: UserProfile | null;
  loading: boolean;
  authReady: boolean;
  userId: string | null;

  signIn: (email: string, password: string) => Promise<SignInResult>;
  signUp: (
    email: string,
    password: string,
    recaptchaToken: string
  ) => Promise<{ success: boolean; id?: string; message?: string }>;

  signOut: (options?: { redirect: boolean }) => Promise<void>;
  reloadUser: (force?: boolean) => Promise<UserProfile | null>;
  updateCurrentUser: (profile: Partial<UserProfile>) => void;

  resendVerificationEmail: () => Promise<void>;
  signInWithGoogle: () => Promise<SignInResult>;

  claims: Partial<Claims> | null;
  refreshClaims: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);
const DEFAULT_AVATAR_FOR_BACKFILL = '/default-avatar.png';

interface AuthProviderProps {
  children: ReactNode;
}

/* ---------------------- internal helpers ---------------------- */

function isInvalidId(id: string | null | undefined): boolean {
  return !id || id === 'guest' || id === 'undefined' || id === 'null';
}

function shallowEqual(a: any, b: any) {
  if (a === b) return true;
  if (!a || !b) return false;
  if (typeof a !== 'object' || typeof b !== 'object') return false;
  const ak = Object.keys(a);
  const bk = Object.keys(b);
  if (ak.length !== bk.length) return false;
  for (const k of ak) {
    if (a[k] !== b[k]) return false;
  }
  return true;
}

function toClaims(u: User, c: any): Partial<Claims> {
  const flatCanPostEvents = c.canPostEvents === true ? true : undefined;
  const flatCanCreateSponsoredPosts =
    c.canCreateSponsoredPosts === true
      ? true
      : c.canCreateSponsored === true
      ? true
      : undefined;

  const capObj = typeof c.capabilities === 'object' ? c.capabilities : {};

  return {
    uid: u.uid,
    role: (c.role as Role) ?? undefined,
    roles: Array.isArray(c.roles) ? c.roles : undefined,
    businessId: typeof c.businessId === 'string' ? c.businessId : undefined,
    capabilities: {
      canPostEvents: capObj.canPostEvents === true ? true : flatCanPostEvents,
      canCreateSponsoredPosts:
        capObj.canCreateSponsoredPosts === true
          ? true
          : capObj.canCreateSponsored === true
          ? true
          : flatCanCreateSponsoredPosts,
    },
    businessAdmin: c.businessAdmin === true,
    businessVerified: c.businessVerified === true,
  };
}

async function refreshClaimsIfNeededCore(user: User | null, remoteClaimsVersion?: number) {
  if (!user) return;
  const res = await user.getIdTokenResult();
  const localVersion = (res.claims as any)?.claimsVersion ?? 0;
  if ((remoteClaimsVersion ?? 0) > localVersion) {
    await user.getIdToken(true);
  }
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<User | null>(null);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [authReady, setAuthReady] = useState(false);
  const [claims, setClaims] = useState<Partial<Claims> | null>(null);

  const router = useRouter();
  const pathname = usePathname();
  const onAuthRoute = pathname?.startsWith('/auth/') ?? false;
  const { toast } = useToast();
  const profileSubRef = useRef<Unsubscribe | null>(null);

  // --- stable refs for router + toast so callbacks can have empty deps ---
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  const toastRef = useRef(toast);
  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);

  // --- keep this boolean fresh for the onSnapshot setup ---
  const onAuthRouteRef = useRef(onAuthRoute);
  useEffect(() => {
    onAuthRouteRef.current = onAuthRoute;
  }, [onAuthRoute]);

  const clearProfileListener = useCallback(() => {
    const unsub = profileSubRef.current;
    if (typeof unsub === 'function') {
      try {
        unsub();
      } catch {}
    }
    profileSubRef.current = null;
  }, []);

  const clearProfileListenerRef = useRef(clearProfileListener);
  useEffect(() => {
    clearProfileListenerRef.current = clearProfileListener;
  }, [clearProfileListener]);

  const readClaims = useCallback(async (u: User | null) => {
    if (!u) {
      setClaims(null);
      return;
    }
    const res = await u.getIdTokenResult(false);
    setClaims(toClaims(u, res.claims));
  }, []);
  const readClaimsRef = useRef(readClaims);
  useEffect(() => {
    readClaimsRef.current = readClaims;
  }, [readClaims]);

  const refreshClaims = useCallback(async () => {
    const u = auth.currentUser;
    if (!u) {
      setClaims(null);
      return;
    }
    await u.getIdToken(true);
    await readClaimsRef.current(u);
  }, []);
  const refreshClaimsRef = useRef(refreshClaims);
  useEffect(() => {
    refreshClaimsRef.current = refreshClaims;
  }, [refreshClaims]);

  /**
   * Mint/refresh a server session using the current Firebase ID token.
   * NOTE: /api/auth/session POST returns session facts (uid/userId),
   * not a profile. We fetch the profile separately afterward.
   */
  const syncSessionWithRetry = useCallback(async (firebaseUser: User) => {
    const attempt = async (force: boolean) => {
      const idToken = await firebaseUser.getIdToken(force);
      return fetch('/api/auth/session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        credentials: 'include',
        cache: 'no-store',
        body: JSON.stringify({ idToken }),
      });
    };

    let res = await attempt(false);
    if (!res.ok) res = await attempt(true);

    if (!res.ok) {
      let code = 'CREATE_SESSION_FAILED';
      try {
        const j = await res.json();
        if (j?.code) code = j.code;
        else if (j?.message) code = j.message;
      } catch {}
      throw new Error(code);
    }

    const payload = await res.json();
    return { userId: (payload.userId ?? null) as string | null };
  }, []);
  const syncSessionWithRetryRef = useRef(syncSessionWithRetry);
  useEffect(() => {
    syncSessionWithRetryRef.current = syncSessionWithRetry;
  }, [syncSessionWithRetry]);

  const reloadUser = useCallback(
    async (force = false): Promise<UserProfile | null> => {
      const firebaseUser = auth.currentUser;
      if (!firebaseUser) {
        setUser(null);
        setCurrentUser(null);
        setClaims(null);
        clearProfileListener();
        return null;
      }

      if (force) await firebaseUser.reload();
      const freshUser = auth.currentUser ?? firebaseUser;
      setUser(freshUser);

      // If email not verified, we don't fetch profile; server session is cleared by observer.
      if (!freshUser.emailVerified) {
        setCurrentUser(null);
        return null;
      }

      // 1) Ensure server session; get canonical id if server knows a remapped doc id
      let canonicalId: string | null = null;
      try {
        const synced = await syncSessionWithRetryRef.current(freshUser);
        canonicalId = synced.userId ?? null;
      } catch (e: any) {
        const msg = String(e?.message || '');
        if (msg.includes('EMAIL_NOT_VERIFIED')) {
          setCurrentUser(null);
          return null;
        }
        if (msg.includes('PROJECT_MISMATCH')) {
          toastRef.current({
            title: 'Firebase project mismatch',
            description:
              'Your Web SDK and Admin SDK are pointing to different Firebase projects. Fix env vars so both match.',
            variant: 'destructive',
          });
        }
        console.warn('syncSessionWithRetry failed (non-fatal):', e);
      }

      // 2) Fetch profile (canonical id preferred, fallback to auth uid; retry once)
      const lookupId = canonicalId || freshUser.uid;
      let profile: UserProfile | null = null;
      try {
        profile = await getUserProfile(lookupId, { timeoutMs: 20000, retryOn5xx: true });
        if (!profile && lookupId !== freshUser.uid) {
          profile = await getUserProfile(freshUser.uid, { timeoutMs: 20000, retryOn5xx: true });
        }
        if (!profile) {
          await new Promise((r) => setTimeout(r, 300));
          profile = await getUserProfile(lookupId, { timeoutMs: 20000, retryOn5xx: true });
        }
      } catch (e) {
        console.warn('getUserProfile failed (non-fatal):', e);
      }

      // 3) Backfill avatar once if missing
      if (profile && !profile.avatarUrl) {
        const avatarToBackfill = freshUser.photoURL || DEFAULT_AVATAR_FOR_BACKFILL;
        try {
          const idToken = await freshUser.getIdToken(false);
          const r = await fetch('/api/users/backfill-photo', {
            method: 'POST',
            credentials: 'include',
            cache: 'no-store',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({ photoURL: avatarToBackfill }),
          });
          if (r.ok) profile.avatarUrl = avatarToBackfill;
        } catch {}
      }

      // 4) Claims refresh if server indicates a higher claimsVersion on the profile
      const remoteClaimsVersion = (profile as any)?.claimsVersion as number | undefined;
      await refreshClaimsIfNeededCore(freshUser, remoteClaimsVersion);
      await readClaimsRef.current(freshUser);

      setCurrentUser((prev) => (shallowEqual(prev, profile) ? prev : profile));
      return profile ?? null;
    },
    [clearProfileListener]
  );
  const reloadUserRef = useRef(reloadUser);
  useEffect(() => {
    reloadUserRef.current = reloadUser;
  }, [reloadUser]);

  const updateCurrentUser = useCallback((profile: Partial<UserProfile>) => {
    setCurrentUser((prev) => {
      const next = prev ? { ...prev, ...profile } : (profile as UserProfile);
      return shallowEqual(prev, next) ? prev : next;
    });
  }, []);

  /* ---------- sign-in/out/up ---------- */

  const signInWithGoogle = useCallback(async (): Promise<SignInResult> => {
    setLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      try {
        await setPersistence(auth, browserLocalPersistence);
      } catch {}

      const result = await signInWithPopup(auth, provider);
      const firebaseUser = result.user;

      // Require verified email
      if (!firebaseUser.emailVerified) {
        try {
          await firebaseSignOut(auth);
        } catch {}
        try {
          await fetch('/api/auth/session', { method: 'DELETE', credentials: 'include', cache: 'no-store' });
        } catch {}
        setUser(null);
        setCurrentUser(null);
        setClaims(null);
        setLoading(false);
        return {
          success: false,
          reason: 'EMAIL_NOT_VERIFIED',
          message: 'Please verify your email to continue.',
        };
      }

      // Mint cookie (POST /api/auth/session); profile is fetched in reloadUser()
      await syncSessionWithRetryRef.current(firebaseUser);

      setUser(firebaseUser);
      await readClaimsRef.current(firebaseUser);

      // Fetch profile now for immediate UI readiness
      const prof = await reloadUserRef.current(false);

      setLoading(false);
      return { success: true, user: prof ?? undefined };
    } catch (error: any) {
      setLoading(false);
      const code = String(error?.code || '').toLowerCase();
      const map: Record<string, string> = {
        'auth/popup-closed-by-user': 'Popup closed before completing sign-in.',
        'auth/cancelled-popup-request': 'Another sign-in is already in progress.',
        'auth/popup-blocked': 'Your browser blocked the sign-in popup. Please allow popups and try again.',
      };
      const message = map[code] || error?.message || 'Google sign-in failed.';
      return {
        success: false,
        reason: 'UNKNOWN_ERROR',
        message,
      };
    }
  }, []);

  const signIn = useCallback(
    async (email: string, password: string): Promise<SignInResult> => {
      setLoading(true);
      try {
        const userCredential = await signInWithEmail(email, password);
        const firebaseUser = userCredential.user;

        if (!firebaseUser.emailVerified) {
          setLoading(false);
          try {
            await firebaseSignOut(auth);
          } catch {}
          try {
            await fetch('/api/auth/session', { method: 'DELETE', credentials: 'include', cache: 'no-store' });
          } catch {}
          setUser(null);
          setCurrentUser(null);
          setClaims(null);
          return { success: false, reason: 'EMAIL_NOT_VERIFIED' };
        }

        // Mint cookie (POST /api/auth/session); profile is fetched in reloadUser()
        await syncSessionWithRetryRef.current(firebaseUser);

        setUser(firebaseUser);
        await readClaimsRef.current(firebaseUser);

        // Fetch profile now for immediate UI readiness
        const prof = await reloadUserRef.current(false);

        setLoading(false);
        return { success: true, user: prof ?? undefined };
      } catch (error: any) {
        setLoading(false);
        if (error?.code === 'auth/invalid-credential') {
          return { success: false, reason: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' };
        }
        if (error?.code === 'auth/user-disabled') {
          return { success: false, reason: 'UNKNOWN_ERROR', message: 'Your account has been disabled.' };
        }
        return { success: false, reason: 'UNKNOWN_ERROR', message: error?.message || 'An unknown error occurred.' };
      }
    },
    []
  );

  const signUp = useCallback(async (email: string, password: string, recaptchaToken: string) => {
    setLoading(true);
    try {
      const cred = await authService.signupWithEmailAndPassword(email, password, recaptchaToken);
      (globalThis as any).__skipAuthObserverOnce = true;
      setUser(cred.user);
      await readClaimsRef.current(cred.user);
      setLoading(false);
      routerRef.current.push(`/auth/verify-email?email=${encodeURIComponent(email)}`);
      return { success: true, id: cred.user.uid };
    } catch (error: any) {
      setLoading(false);
      let message = 'An unexpected error occurred.';
      if (error?.code === 'auth/email-already-in-use') message = 'This email address is already in use.';
      else if (typeof error?.message === 'string') message = error.message;
      return { success: false, message };
    }
  }, []);

  const resendVerificationEmail = useCallback(async () => {
    try {
      await authService.resendVerificationEmail();
      toastRef.current({ title: 'Verification email sent' });
    } catch (e: any) {
      toastRef.current({
        title: 'Error Sending Email',
        description: e?.message || 'Please try again shortly.',
        variant: 'destructive',
      });
    }
  }, []);

  const signOut = useCallback(async (options = { redirect: true }) => {
    setLoading(true);
    try {
      clearProfileListenerRef.current?.();
      await firebaseSignOut(auth);
      try {
        await fetch('/api/auth/session', { method: 'DELETE', credentials: 'include', cache: 'no-store' });
      } catch {
        /* non-fatal */
      }
    } catch (error: any) {
      console.error('Sign out error:', error);
    } finally {
      setUser(null);
      setCurrentUser(null);
      setClaims(null);
      setLoading(false);
      if (options.redirect) {
        toastRef.current({ title: 'Signed Out', description: 'You have been successfully signed out.' });
        routerRef.current.push('/auth/login');
      }
    }
  }, []);

  /* ---------- OPTIONAL: Mute Firestore on /auth/* entirely ---------- */
  useEffect(() => {
    const db = getFirestore();
    if (onAuthRoute) {
      disableNetwork(db).catch(() => {});
      clearProfileListener();
    } else {
      enableNetwork(db).catch(() => {});
    }
  }, [onAuthRoute, clearProfileListener]);

  /* ---------- main auth observer: subscribe ONCE ---------- */
  useEffect(() => {
    let mounted = true;

    (async () => {
      try {
        await setPersistence(auth, browserLocalPersistence);
      } catch (err) {
        console.error('Failed to set Firebase auth persistence:', err);
      }
    })();

    // Attach a profile listener to the **canonical userId** (doc id), not necessarily auth.uid
    async function attachProfileListenerOnce(firebaseUser: User, userDocId: string) {
      if (isInvalidId(userDocId)) {
        console.warn('[auth] skip profile listen — invalid userId:', userDocId);
        return;
      }

      const db = getFirestore();
      const ref = doc(db, 'users', userDocId);
      let retried = false;

      profileSubRef.current = onSnapshot(
        ref,
        async (snap) => {
          const data = snap.data() as any | undefined;
          if (data) {
            setCurrentUser((prev) => {
              const merged = { ...(prev ?? {}), ...data, id: userDocId } as UserProfile;
              return shallowEqual(prev, merged) ? prev : merged;
            });
          }

          const remoteClaimsVersion: number | undefined = data?.claimsVersion;
          await refreshClaimsIfNeededCore(firebaseUser, remoteClaimsVersion);
          try {
            const latest = await firebaseUser.getIdTokenResult();
            const nextClaims = toClaims(firebaseUser, latest.claims);
            setClaims((prev) => (shallowEqual(prev, nextClaims) ? prev : nextClaims));
          } catch {}
        },
        async (err: FirestoreError) => {
          if (err?.code === 'permission-denied') {
            if (!retried) {
              retried = true;
              try {
                await firebaseUser.getIdToken(true);
                await new Promise((r) => setTimeout(r, 300));
                try {
                  profileSubRef.current?.();
                } catch {}
                profileSubRef.current = null;
                await attachProfileListenerOnce(firebaseUser, userDocId);
                return;
              } catch {}
            }
            console.warn('[auth] permission-denied on', ref.path, '(giving up after one retry)');
            return;
          }
          console.error('[auth] Firestore onSnapshot error:', err);
        }
      );
    }

    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!mounted) return;

      clearProfileListenerRef.current?.();

      if ((globalThis as any).__skipAuthObserverOnce) {
        (globalThis as any).__skipAuthObserverOnce = undefined;
        setLoading(false);
        setAuthReady(true);
        return;
      }

      if (firebaseUser) {
        setUser(firebaseUser);

        if (!firebaseUser.emailVerified) {
          setCurrentUser(null);
          setClaims(null);
          try {
            await fetch('/api/auth/session', { method: 'DELETE', credentials: 'include', cache: 'no-store' });
          } catch {}
          setLoading(false);
          setAuthReady(true);
          return;
        }

        // Ensure server session + fetch profile (gives us canonical userId)
        const prof = await reloadUserRef.current(false);
        const listenUserId = prof?.id ?? firebaseUser.uid;

        if (!onAuthRouteRef.current) {
          await attachProfileListenerOnce(firebaseUser, listenUserId);
        }
      } else {
        setUser(null);
        setCurrentUser(null);
        setClaims(null);
      }

      setLoading(false);
      setAuthReady(true);
    });

    return () => {
      mounted = false;
      clearProfileListenerRef.current?.();
      unsub();
    };
  }, []);

  // Derive the only volatile primitive we need for the context value
  const userId = currentUser?.id ?? null;

  const value = useMemo<AuthContextType>(
    () => ({
      user,
      currentUser,
      loading,
      authReady,
      userId,
      signIn,
      signUp,
      signOut,
      reloadUser,
      updateCurrentUser,
      resendVerificationEmail,
      signInWithGoogle,
      claims,
      refreshClaims,
    }),
    [
      user,
      currentUser,
      loading,
      authReady,
      userId,
      claims,
      signIn,
      signUp,
      signOut,
      reloadUser,
      updateCurrentUser,
      resendVerificationEmail,
      signInWithGoogle,
      refreshClaims,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = (): AuthContextType => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
};

export const authOptions = {};
