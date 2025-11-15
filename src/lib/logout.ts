// src/lib/logout.ts
'use client';

import { getAuth, signOut } from 'firebase/auth';
import { useRouter } from 'next/navigation';

/**
 * Fully logs out the user:
 * 1. Clears your server session cookie (/api/auth/session DELETE)
 * 2. Signs out of Firebase Auth client
 * 3. Optionally redirects to /auth/login
 */
export async function logout(redirectToLogin: boolean = true) {
  try {
    // 1️⃣ Clear server-side session cookie
    await fetch('/api/auth/session', {
      method: 'DELETE',
      credentials: 'include',
      cache: 'no-store',
    });
  } catch (err) {
    console.error('[logout] failed to clear session cookie', err);
  }

  try {
    // 2️⃣ Sign out Firebase Auth client (if initialized)
    const auth = getAuth();
    if (auth?.currentUser) {
      await signOut(auth);
    }
  } catch (err) {
    console.warn('[logout] Firebase signOut failed (likely not initialized)', err);
  }

  // 3️⃣ Redirect to /auth/login (optional)
  if (redirectToLogin && typeof window !== 'undefined') {
    // Start fresh — never preserve a `next` param here
    window.location.replace('/auth/login');
  }
}

/**
 * React hook convenience wrapper.
 *
 * Usage:
 * ```tsx
 * import { useLogout } from '@/lib/logout';
 * const logout = useLogout();
 * <Button onClick={logout}>Sign out</Button>
 * ```
 */
export function useLogout() {
  const router = useRouter();
  return async () => {
    await logout(false);
    router.replace('/auth/login');
  };
}
