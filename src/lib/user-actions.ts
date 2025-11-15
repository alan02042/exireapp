// src/lib/user-actions.ts
'use client';

import { z } from 'zod';
import type { UserProfile } from '@/types/user';

/* ──────────────────────────────────────────────────────────────
 * Helpers
 * ────────────────────────────────────────────────────────────── */
function isFormData(v: unknown): v is FormData {
  return typeof FormData !== 'undefined' && v instanceof FormData;
}

async function parseJsonSafe<T = any>(res: Response): Promise<T | undefined> {
  try {
    return (await res.json()) as T;
  } catch {
    return undefined;
  }
}

/** Current absolute origin (defensive; helps in iframes/unusual bases) */
function currentOrigin(): string {
  try {
    // In client-side runtime this should always exist
    return window.location.origin;
  } catch {
    return '';
  }
}

/** Build absolute URL from a path that starts with "/" */
function abs(path: string): string {
  if (!path.startsWith('/')) return path;
  const origin = currentOrigin();
  return origin ? `${origin}${path}` : path;
}

/** Small helper: add a timeout to fetch and honor a caller-provided AbortSignal. */
export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: (RequestInit & { timeoutMs?: number }) = {}
) {
  const { timeoutMs = 15000, signal: externalSignal, ...rest } = init;

  // Fail fast if the caller's signal is already aborted
  if (externalSignal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  // Controller for timeout
  const timeoutCtrl = new AbortController();
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  if (timeoutMs > 0) {
    timeoutId = setTimeout(() => timeoutCtrl.abort(), timeoutMs);
  }

  // Compose signals: prefer AbortSignal.any if available; otherwise forward external abort.
  let signal: AbortSignal | undefined = timeoutCtrl.signal;
  let cleanup: (() => void) | undefined;
  if (externalSignal) {
    const anyFn = (AbortSignal as unknown as { any?: (signals: AbortSignal[]) => AbortSignal })?.any;
    if (anyFn) {
      signal = anyFn([externalSignal, timeoutCtrl.signal]);
    } else {
      const onAbort = () => timeoutCtrl.abort();
      externalSignal.addEventListener('abort', onAbort, { once: true });
      cleanup = () => externalSignal.removeEventListener('abort', onAbort);
    }
  }

  try {
    return await fetch(input, { ...rest, signal });
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
    if (cleanup) cleanup();
  }
}

/** Best-effort: include a Firebase ID token if we have one (never throws). */
async function withAuthHeaders(base: HeadersInit = {}): Promise<HeadersInit> {
  try {
    const { getAuth } = await import('firebase/auth');
    const u = getAuth().currentUser;
    if (!u) return base;
    const token = await u.getIdToken().catch(() => null); // no force refresh; never throw
    return token ? { ...base, Authorization: `Bearer ${token}` } : base;
  } catch {
    return base;
  }
}

/* ──────────────────────────────────────────────────────────────
 * SIGNUP (userId-first server flow)
 * ────────────────────────────────────────────────────────────── */

// Keep client regex in sync with server
const USER_ID_REGEX = /^[a-z0-9_-]{3,40}$/;

const SignupPayload = z.object({
  // Required
  uid: z.string().min(10, 'uid is required'),
  email: z.string().email(),
  // Optional but common
  isBusiness: z.boolean().optional().default(false),
  firstName: z.string().optional().nullable(),
  lastName: z.string().optional().nullable(),
  companyName: z.string().optional().nullable(),
  handleBase: z.string().optional().nullable(), // server ensures uniqueness
  photoURL: z.string().url().optional().nullable(),
  // Optional: choose a canonical Firestore doc id
  userId: z
    .string()
    .min(3)
    .max(40)
    .regex(USER_ID_REGEX, 'userId must match /^[a-z0-9_-]{3,40}$/')
    .optional()
    .nullable(),
});

export type CreateUserProfileArgs = z.infer<typeof SignupPayload>;

/**
 * Creates the user profile through /api/auth/signup.
 * Tries one read of the created profile; non-fatal if not yet available.
 */
export async function createUserProfile(args: CreateUserProfileArgs): Promise<UserProfile> {
  const parsed = SignupPayload.safeParse(args);
  if (!parsed.success) {
    throw new Error(parsed.error.errors.map((e) => e.message).join(', '));
  }

  const headers = await withAuthHeaders({ 'Content-Type': 'application/json' });

  const res = await fetchWithTimeout(abs('/api/auth/signup'), {
    method: 'POST',
    headers,
    cache: 'no-store',
    credentials: 'include',
    body: JSON.stringify(parsed.data),
    timeoutMs: 15000,
  });

  const body = await parseJsonSafe<{
    success?: boolean;
    message?: string;
    handle?: string | null;
    userId?: string; // canonical Firestore doc id
  }>(res);

  if (!res.ok || !body?.success) {
    throw new Error(body?.message || `Failed to create profile (${res.status})`);
  }

  // Use the canonical userId if provided, otherwise fall back to uid
  const canonicalId = body.userId || parsed.data.userId || parsed.data.uid;

  // Try to fetch the created profile once (non-fatal if not ready yet).
  try {
    const full = await getUserProfile(canonicalId, { retryOn5xx: true });
    if (full) return full;
  } catch {
    // swallow; we'll return a minimal placeholder
  }

  // Minimal placeholder; the AuthProvider can fetch later
  return {
    id: canonicalId,
    email: parsed.data.email,
  } as UserProfile;
}

/* ──────────────────────────────────────────────────────────────
 * Update profile (images, bio, socials, etc.)
 * ────────────────────────────────────────────────────────────── */
export async function updateUserProfile(
  userId: string, // canonical Firestore doc id
  data: FormData | Record<string, any>
): Promise<UserProfile> {
  let form: FormData;

  if (isFormData(data)) {
    form = data;
  } else {
    form = new FormData();
    Object.entries(data).forEach(([k, v]) => {
      if (v === undefined || v === null) return;
      form.append(k, typeof v === 'string' ? v : JSON.stringify(v));
    });
  }

  // Server now expects `userId` (camelCase)
  if (!form.has('userId')) form.append('userId', userId);

  const headers = await withAuthHeaders();

  const res = await fetchWithTimeout(abs('/api/users/update-profile'), {
    method: 'POST',
    cache: 'no-store',
    credentials: 'include',
    headers,
    body: form,
    timeoutMs: 20000, // uploads may take a bit longer
  });

  // New route returns: { success: boolean, profile?: UserProfile, message?: string }
  const body = await parseJsonSafe<{ success?: boolean; message?: string; profile?: Partial<UserProfile> } & Partial<UserProfile>>(res);

  if (!res.ok || !body?.success) {
    throw new Error(body?.message || `Failed to update profile (${res.status})`);
  }

  // Prefer the explicit `profile` if present; otherwise merge tolerant partials
  const patched: UserProfile =
    (body.profile as UserProfile) ||
    ({
      id: userId,
      ...(body as any),
    } as UserProfile);

  return patched;
}

/* ──────────────────────────────────────────────────────────────
 * Get profile by id (userId-first; UID tolerated by API)
 * ────────────────────────────────────────────────────────────── */
type GetProfileOpts = { timeoutMs?: number; retryOn5xx?: boolean };

// Include optional claimsVersion in the return type to avoid TS errors elsewhere.
export type UserProfileWithClaims = UserProfile & { claimsVersion?: number };

/** de-dupe identical console errors within a microtask to reduce noise */
let lastErrorKey: string | null = null;
let lastErrorTick = 0;

export async function getUserProfile(
  userId: string,
  opts: GetProfileOpts = {}
): Promise<UserProfileWithClaims | null> {
  try {
    // Include auth if available to allow owner-only fields in response
    const headers = await withAuthHeaders();

    const res = await fetchWithTimeout(abs(`/api/users/${encodeURIComponent(userId)}`), {
      cache: 'no-store',
      credentials: 'include',
      headers: { ...headers, Accept: 'application/json' },
      timeoutMs: opts.timeoutMs ?? 20000,
    });

    if (res.status === 404 || res.status === 403) return null;

    // Be tolerant of both shapes:
    // 1) raw profile JSON
    // 2) legacy wrapper { ok, profile }
    const body = await parseJsonSafe<any>(res);

    if (!res.ok) {
      if (opts.retryOn5xx && res.status >= 500 && res.status < 600) {
        await new Promise((r) => setTimeout(r, 250));
        return await getUserProfile(userId, { ...opts, retryOn5xx: false });
      }
      const msg = body?.message || `Failed to fetch profile (${res.status})`;
      throw new Error(msg);
    }

    if (body && typeof body === 'object') {
      if ('profile' in body) {
        // wrapper shape
        return (body.profile ?? null) as UserProfileWithClaims | null;
      }
      // raw profile (heuristic)
      if ('id' in body || 'handle' in body || 'avatarUrl' in body) {
        return body as UserProfileWithClaims;
      }
    }

    // Unexpected shape – treat as not found
    return null;
  } catch (error: any) {
    // Avoid spamming identical console lines in the same tick
    const key = String(error?.message || error?.name || 'error');
    const now = Date.now();
    if (key !== lastErrorKey || now - lastErrorTick > 250) {
      lastErrorKey = key;
      lastErrorTick = now;
      const name = error?.name || error?.constructor?.name;
      const domEx = (typeof DOMException !== 'undefined' ? DOMException : undefined) as any;
      const isAbort =
        name === 'AbortError' ||
        (!!domEx && error instanceof domEx && error.name === 'AbortError') ||
        /aborted/i.test(String(error?.message));
      if (!isAbort) {
        console.error('Failed to fetch user profile:', error);
      }
    }
    return null;
  }
}

/* ──────────────────────────────────────────────────────────────
 * OPTIONAL helpers for handle UX (Edit Profile page)
 * ────────────────────────────────────────────────────────────── */

export async function checkHandleAvailability(handle: string): Promise<{
  ok: boolean;
  valid: boolean;
  available: boolean;
  handle: string; // normalized (no "@")
  suggestion?: string;
}> {
  const res = await fetchWithTimeout(abs(`/api/users/handle?handle=${encodeURIComponent(handle)}`), {
    cache: 'no-store',
    credentials: 'include',
    headers: { Accept: 'application/json' },
    timeoutMs: 10000,
  });
  const body = await parseJsonSafe<any>(res);
  if (!res.ok) {
    throw new Error(body?.message || 'Failed to check handle availability');
  }
  return body;
}

/** Change the current user's handle (server verifies session or Bearer token). */
export async function changeUserHandle(newHandle: string, idToken?: string): Promise<string> {
  // If caller didn’t pass a token, try to fetch one here.
  let headers: HeadersInit = { 'Content-Type': 'application/json' };
  if (idToken) {
    headers = { ...headers, Authorization: `Bearer ${idToken}` };
  } else {
    headers = await withAuthHeaders(headers);
  }

  const res = await fetchWithTimeout(abs('/api/users/handle'), {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ handle: newHandle }),
    cache: 'no-store',
    credentials: 'include',
    timeoutMs: 12000,
  });

  const body = await parseJsonSafe<{ ok?: boolean; handle?: string; message?: string }>(res);
  if (!res.ok || !body?.ok || !body.handle) {
    throw new Error(body?.message || 'Failed to change handle');
  }
  return body.handle; // normalized, without "@"
}

/* ──────────────────────────────────────────────────────────────
 * NEW: Follow / Unfollow actions (Profile action bar)
 * ────────────────────────────────────────────────────────────── */

/**
 * Follow a user. Server is expected to:
 *  - Auth via Bearer token/cookie
 *  - Update followers/following collections or arrays
 *  - Return current followersCount (optional)
 *
 * Route contract (suggested):
 *  POST /api/users/[userId]/follow
 *  -> { ok: true, following: true, followersCount?: number, message?: string }
 */
export async function followUser(
  targetUserId: string,
  opts: { timeoutMs?: number } = {}
): Promise<{ ok: boolean; following: boolean; followersCount?: number; message?: string }> {
  if (!targetUserId) throw new Error('targetUserId is required');
  const headers = await withAuthHeaders({ 'Content-Type': 'application/json' });

  const res = await fetchWithTimeout(abs(`/api/users/${encodeURIComponent(targetUserId)}/follow`), {
    method: 'POST',
    headers,
    cache: 'no-store',
    credentials: 'include',
    timeoutMs: opts.timeoutMs ?? 12000,
  });

  const body = await parseJsonSafe<{ ok?: boolean; following?: boolean; followersCount?: number; message?: string }>(res);
  if (!res.ok || !body?.ok) {
    throw new Error(body?.message || `Failed to follow (${res.status})`);
  }
  return {
    ok: true,
    following: !!body.following,
    followersCount: body.followersCount,
    message: body.message,
  };
}

/**
 * Unfollow a user.
 *
 * Route contract (suggested):
 *  DELETE /api/users/[userId]/follow
 *  -> { ok: true, following: false, followersCount?: number, message?: string }
 */
export async function unfollowUser(
  targetUserId: string,
  opts: { timeoutMs?:  number } = {}
): Promise<{ ok: boolean; following: boolean; followersCount?: number; message?: string }> {
  if (!targetUserId) throw new Error('targetUserId is required');
  const headers = await withAuthHeaders();

  const res = await fetchWithTimeout(abs(`/api/users/${encodeURIComponent(targetUserId)}/follow`), {
    method: 'DELETE',
    headers,
    cache: 'no-store',
    credentials: 'include',
    timeoutMs: opts.timeoutMs ?? 12000,
  });

  const body = await parseJsonSafe<{ ok?: boolean; following?: boolean; followersCount?: number; message?: string }>(res);
  if (!res.ok || !body?.ok) {
    throw new Error(body?.message || `Failed to unfollow (${res.status})`);
  }
  return {
    ok: true,
    following: !!body.following, // expected false
    followersCount: body.followersCount,
    message: body.message,
  };
}

/* ──────────────────────────────────────────────────────────────
 * NEW: Open/create a Direct Message thread
 * ────────────────────────────────────────────────────────────── */

/**
 * Open (or create) a DM thread between the current user and `partnerId`.
 * Server should return a thread id or a canonical thread URL.
 *
 * Route contract (suggested):
 *  POST /api/messages/threads  { partnerId }
 *  -> { ok: true, threadId: string, url?: string }
 */
export async function openDirectMessageThread(
  partnerId: string,
  opts: { timeoutMs?: number } = {}
): Promise<{ ok: boolean; threadId: string; url: string }> {
  if (!partnerId) throw new Error('partnerId is required');

  const headers = await withAuthHeaders({ 'Content-Type': 'application/json' });

  const res = await fetchWithTimeout(abs('/api/messages/threads'), {
    method: 'POST',
    headers,
    cache: 'no-store',
    credentials: 'include',
    body: JSON.stringify({ partnerId }),
    timeoutMs: opts.timeoutMs ?? 12000,
  });

  const body = await parseJsonSafe<{ ok?: boolean; threadId?: string; url?: string; message?: string }>(res);
  if (!res.ok || !body?.ok || !body?.threadId) {
    throw new Error(body?.message || `Failed to open message thread (${res.status})`);
  }

  // If server didn't return a URL, fall back to a conventional route.
  const url = body.url || `/messages/${encodeURIComponent(body.threadId)}`;
  return { ok: true, threadId: body.threadId, url };
}
