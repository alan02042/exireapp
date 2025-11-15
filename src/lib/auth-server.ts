import { NextRequest } from 'next/server';
import { adminAuth, adminDb, ensureAdminReady } from '@/lib/firebase-admin';
import { USER_PROFILE_COLLECTION } from '@/lib/constants';

/** Robust serializer for Firestore-y values */
function toSafe(v: any): any {
  if (v === null || typeof v !== 'object') return v;

  // Timestamp
  if (typeof v.toDate === 'function') {
    try { return v.toDate().toISOString(); } catch {}
  }
  // DocumentReference
  if (typeof v.path === 'string' && typeof v.id === 'string') {
    return { __ref: v.path, id: v.id };
  }
  // GeoPoint
  if (typeof v.latitude === 'number' && typeof v.longitude === 'number') {
    return { __geo: { lat: v.latitude, lng: v.longitude } };
  }
  // Bytes
  if (typeof v.toBase64 === 'function') {
    try { return { __bytes: v.toBase64() }; } catch { return '__bytes'; }
  }
  // Arrays/objects
  if (Array.isArray(v)) return v.map(toSafe);

  const out: Record<string, any> = {};
  for (const k in v) {
    try { out[k] = toSafe(v[k]); }
    catch { out[k] = `__err:${k}`; }
  }
  return out;
}

type Options = {
  /** Expensive; keep true for mutating handlers, false for basic reads */
  checkRevoked?: boolean;
  /** Try Authorization: Bearer <ID token> if there is no session cookie */
  allowBearer?: boolean;
  /** Also return custom claims (role, businessVerified, minimal extras) */
  includeClaims?: boolean;
};

/** Match the cookie names used by /api/auth/session. */
function cookieCandidatesFromEnv(): string[] {
  const explicit = process.env.SESSION_COOKIE_NAME?.trim();
  // Prefer explicit if provided, then __Host-session (dev), then session (prod), also accept legacy __session.
  return explicit
    ? [explicit, '__Host-session', 'session', '__session']
    : ['__Host-session', 'session', '__session'];
}

function readSessionCookieFromRequest(req: NextRequest): string | null {
  const names = cookieCandidatesFromEnv();
  for (const name of names) {
    const val = req.cookies.get(name)?.value;
    if (val) return val;
  }
  return null;
}

async function verifyFromRequest(
  req: NextRequest,
  opts: { checkRevoked: boolean; allowBearer: boolean }
): Promise<any | null> {
  const { checkRevoked, allowBearer } = opts;

  // Prefer session cookie (revocation-aware)
  const sessionCookie = readSessionCookieFromRequest(req);
  if (sessionCookie) {
    try {
      return await adminAuth.verifySessionCookie(sessionCookie, checkRevoked);
    } catch (e) {
      // fall through to bearer if allowed
    }
  }

  if (allowBearer) {
    // Try both 'authorization' and 'Authorization'
    const authz = req.headers.get('authorization') || req.headers.get('Authorization') || '';
    const m = authz.match(/^Bearer\s+(.+)$/i);
    if (m) {
      try {
        return await adminAuth.verifyIdToken(m[1], checkRevoked);
      } catch {
        return null;
      }
    }
  }

  return null;
}

/** Resolve canonical userId (Firestore doc id) from uid. */
async function resolveUserIdFromUid(uid: string): Promise<string | null> {
  // Fast path: doc id == uid
  const ref = adminDb.collection(USER_PROFILE_COLLECTION).doc(uid);
  const snap = await ref.get();
  if (snap.exists) return snap.id;

  // Canonical path: find doc where field "uid" matches the auth uid
  const q = await adminDb
    .collection(USER_PROFILE_COLLECTION)
    .where('uid', '==', uid)
    .limit(1)
    .get();

  if (!q.empty) return q.docs[0].id;
  return null;
}

/**
 * Get the authenticated app user from the request.
 * - Prefers Firebase session cookie (explicit | __Host-session | session | __session)
 * - Optionally falls back to Bearer ID token
 * - Resolves canonical Firestore doc id (userId-first), not just the UID
 * - Returns a safe, serialized profile shape (always includes { id })
 */
export async function getAuthUserFromRequest(
  req: NextRequest,
  opts: Options = {}
): Promise<
  ({ id: string; claims?: { role?: string; businessVerified?: boolean; roles?: string[]; capabilities?: Record<string, any> } } &
    Record<string, any>) | null
> {
  const {
    checkRevoked = true,
    allowBearer = false,
    includeClaims = false,
  } = opts;

  try {
    await ensureAdminReady();

    const decoded = await verifyFromRequest(req, { checkRevoked, allowBearer });
    if (!decoded) return null;

    const uid: string = decoded.uid;

    // Resolve canonical userId (doc id), fallback to uid if no profile exists yet
    const userId = (await resolveUserIdFromUid(uid)) ?? uid;

    // Fetch profile doc, if it exists
    const docRef = adminDb.collection(USER_PROFILE_COLLECTION).doc(userId);
    const snap = await docRef.get();
    const data = snap.exists ? (snap.data() as any) : undefined;

    // If profile missing, add a few token fields so caller still has useful info
    const tokenAugment = data
      ? {}
      : {
          email: decoded.email ?? undefined,
          emailVerified: !!(decoded as any)?.email_verified,
        };

    // Build a safe profile (id-first; keep legacy uid if present)
    const { uid: _legacyUid, id: _docId, ...rest } = (data ?? {}) as any;
    const profile = toSafe({
      id: userId,
      uid: data?.uid ?? uid, // keep legacy alias for callers that still expect it
      ...tokenAugment,
      ...rest,
    });

    if (includeClaims) {
      // Prefer claims from the decoded token (no extra round-trip)
      const c = (decoded as any) || {};
      const role = typeof c.role === 'string' ? (c.role as string) : undefined;
      const businessVerified = c.businessVerified === true;
      const roles = Array.isArray(c.roles) ? (c.roles as string[]) : undefined;
      const capabilities =
        c.capabilities && typeof c.capabilities === 'object' ? (c.capabilities as Record<string, any>) : undefined;

      return { ...profile, claims: { role, businessVerified, roles, capabilities } };
    }

    return profile;
  } catch (error) {
    // Avoid leaking token details; log minimal info
    console.error('[getAuthUserFromRequest] error:', (error as any)?.message || error);
    return null;
  }
}