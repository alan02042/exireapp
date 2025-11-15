// src/lib/auth/isBusinessPoster.ts
import { getAuth } from 'firebase/auth';

/**
 * Force-refresh the current user's ID token so new custom claims
 * (e.g., businessVerified / capabilities.canPostEvents) are available immediately.
 *
 * Safe to call even if no user is signed in.
 */
export async function refreshClaims(): Promise<void> {
  if (typeof window === 'undefined') return;
  const auth = getAuth();
  const user = auth.currentUser;
  if (!user) return;
  await user.getIdToken(true); // forces a refresh
}

/**
 * Read the current claims snapshot from the ID token.
 * @param opts.forceRefresh Set true if you just granted claims and need them now.
 */
export async function getClaimsSnapshot(opts?: { forceRefresh?: boolean }): Promise<Record<string, unknown>> {
  if (typeof window === 'undefined') return {};
  const auth = getAuth();
  const user = auth.currentUser;
  if (!user) return {};
  const idTokenResult = await user.getIdTokenResult(!!opts?.forceRefresh);
  return (idTokenResult.claims as Record<string, unknown>) ?? {};
}

/** Internal: predicate for business posting privileges from claim fields */
function hasBusinessPostingClaims(claims: Record<string, unknown>): boolean {
  const roles = Array.isArray((claims as any).roles) ? ((claims as any).roles as string[]) : [];
  const capabilities = (claims as any)?.capabilities as { canPostEvents?: boolean } | undefined;

  return (
    (claims as any)?.businessAdmin === true ||
    (claims as any)?.businessVerified === true ||
    capabilities?.canPostEvents === true ||
    roles.includes('business-admin')
  );
}

/** Tiny helper for a no-hang fetch. */
async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit & { timeoutMs?: number } = {}
) {
  const { timeoutMs = 10000, ...rest } = init;
  const ac = new AbortController();
  const id = timeoutMs > 0 ? setTimeout(() => ac.abort(), timeoutMs) : null;
  try {
    return await fetch(input, { ...rest, signal: ac.signal });
  } finally {
    if (id) clearTimeout(id);
  }
}

/**
 * Checks if the current user can post Explore events.
 * Sources (in this order):
 *  1) Custom claims: businessAdmin | businessVerified | capabilities.canPostEvents | roles[] contains 'business-admin'
 *  2) Fallback server lookup via /api/users/[id] (pass UID; server resolves to userId)
 *     — avoids client Firestore reads that break in userId-first or via security rules.
 *
 * @param opts.forceRefresh Pass true right after granting to force an ID token refresh.
 */
export async function isBusinessPoster(opts?: { forceRefresh?: boolean }): Promise<boolean> {
  try {
    // SSR/edge safety: this util is browser-only
    if (typeof window === 'undefined') return false;

    const auth = getAuth();
    const user = auth.currentUser;
    if (!user) return false;

    // Primary: custom claims in ID token
    const claims = await getClaimsSnapshot({ forceRefresh: !!opts?.forceRefresh });
    if (hasBusinessPostingClaims(claims)) {
      return true;
    }

    // Fallback: server-side profile (tolerates UID and resolves to userId)
    try {
      const res = await fetchWithTimeout(`/api/users/${encodeURIComponent(user.uid)}`, {
        cache: 'no-store',
        credentials: 'same-origin',
        timeoutMs: 8000,
      });

      if (!res.ok) return false;

      const json = await res.json().catch(() => ({} as any));
      const profile = json?.profile as
        | { roles?: string[]; businessVerified?: boolean; capabilities?: { canPostEvents?: boolean } }
        | undefined;

      if (!profile) return false;

      const roles = Array.isArray(profile.roles) ? profile.roles : [];
      const canPost =
        profile.businessVerified === true ||
        (profile.capabilities?.canPostEvents === true) ||
        roles.includes('business-admin');

      return !!canPost;
    } catch {
      return false;
    }
  } catch {
    // Token retrieval failed or auth not ready
    return false;
  }
}

export default isBusinessPoster;
