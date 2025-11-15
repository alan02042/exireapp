// src/lib/server-auth.ts
import { cookies } from 'next/headers';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { USER_PROFILE_COLLECTION } from '@/lib/constants';

type Claims = Record<string, any> | null;

/**
 * Strip standard ID token fields; return only your custom claims.
 * NOTE: uid is not included here — it's returned separately by callers.
 */
function extractCustomClaims(decoded: any): Claims {
  if (!decoded || typeof decoded !== 'object') return null;

  const {
    uid,                     // excluded from claims payload
    iat, exp, aud, iss, sub, auth_time,
    firebase,
    email, email_verified,
    name, picture,
    // everything else is treated as a custom claim
    ...rest
  } = decoded;

  // If there are no custom fields, return null for a cleaner UX upstream
  return Object.keys(rest).length ? rest : null;
}

/**
 * Verifies the revocation-aware Firebase session cookie and returns
 * the Auth uid + custom claims (role, businessVerified, capabilities, etc.).
 *
 * Looks for both "session" (your routes use this) and "__session" (GAE default).
 */
export async function getSessionUserAndClaims(): Promise<{
  user: { uid: string } | null;
  claims: Claims;
}> {
  const jar = cookies(); // App Router cookie API (sync)
  const session =
    jar.get('session')?.value ??
    jar.get('__session')?.value ??
    null;

  if (!session) return { user: null, claims: null };

  try {
    // revocation-aware
    const decoded = await adminAuth.verifySessionCookie(session, true);
    const uid: string = decoded.uid;
    const claims = extractCustomClaims(decoded);
    return { user: { uid }, claims };
  } catch {
    // Invalid/expired cookie
    return { user: null, claims: null };
  }
}

/**
 * Resolve canonical userId (Firestore doc id) for the current session.
 * Fast path: try /users/{uid} directly before running a query on uid.
 */
export async function getSessionContext(): Promise<{
  uid: string | null;
  userId: string | null;
  claims: Claims;
}> {
  const { user, claims } = await getSessionUserAndClaims();
  const uid = user?.uid ?? null;

  if (!uid) return { uid: null, userId: null, claims };

  try {
    // Fast path: doc id equals uid?
    const directRef = adminDb.collection(USER_PROFILE_COLLECTION).doc(uid);
    const directSnap = await directRef.get();
    if (directSnap.exists) {
      return { uid, userId: uid, claims };
    }

    // Fallback: legacy model where `uid` is a field on the doc
    const q = await adminDb
      .collection(USER_PROFILE_COLLECTION)
      .where('uid', '==', uid)
      .limit(1)
      .get();

    const userId = q.empty ? null : q.docs[0].id;
    return { uid, userId, claims };
  } catch {
    // DB temporarily unavailable — still return uid so callers can decide
    return { uid, userId: null, claims };
  }
}

/**
 * Helper for routes that require an authenticated session.
 * Throws 401 with a small JSON payload when no session is present.
 */
export async function requireSessionContext(): Promise<{
  uid: string;
  userId: string | null;
  claims: Claims;
}> {
  const ctx = await getSessionContext();
  if (!ctx.uid) {
    const err = new Error('Unauthorized');
    // @ts-expect-error attach http status for route handlers that catch it
    err.status = 401;
    throw err;
  }
  return ctx as { uid: string; userId: string | null; claims: Claims };
}
