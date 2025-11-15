// src/app/api/auth/signup/route.ts
import { z } from 'zod';
import { NextRequest, NextResponse } from 'next/server';
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import {
  createUserProfile,
  getUserIdByUid,
  setUserBusinessClaims,
} from '@/services/user-service';
import { USER_PROFILE_COLLECTION } from '@/lib/constants';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const baseHeaders = {
  'Cache-Control': 'no-store',
  Vary: 'Cookie, Authorization',
} as const;

// Keep server regex in sync with client
const USER_ID_REGEX = /^[a-z0-9_-]{3,40}$/;

/** Normalize a requested userId (lowercase + regex gate) */
function normalizeUserId(raw?: string | null): string | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  return USER_ID_REGEX.test(v) ? v : null;
}

/** Lightly sanitize a handle base (remove leading @, spaces, and non-url-safe chars) */
function sanitizeHandleBase(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/^@+/, '');
  // allow letters, numbers, _ and -; collapse others to -
  const safe = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return safe || null;
}

/** Prefer explicit name; otherwise accept common variants (and Firebase's __session for completeness). */
function cookieCandidates(): string[] {
  const explicit = process.env.SESSION_COOKIE_NAME?.trim();
  return explicit
    ? [explicit, '__Host-session', 'session', '__session']
    : ['__Host-session', 'session', '__session'];
}

function getSessionCookie(req: NextRequest): string | null {
  for (const name of cookieCandidates()) {
    const v = req.cookies.get(name)?.value;
    if (v) return v;
  }
  return null;
}

function bearer(req: NextRequest): string | null {
  const m = (req.headers.get('authorization') || '').match(/^Bearer\s+(.+)$/i);
  return m?.[1]?.trim() || null;
}

async function decodeAuth(
  req: NextRequest
): Promise<{ uid: string; email?: string; name?: string; picture?: string } | null> {
  const { adminAuth } = getFirebaseAdmin();

  // 1) Prefer revocation-aware session cookie
  const session = getSessionCookie(req);
  if (session) {
    try {
      const d = await adminAuth.verifySessionCookie(session, true);
      return {
        uid: d.uid,
        email: d.email ?? undefined,
        name: d.name ?? undefined,
        picture: d.picture ?? undefined,
      };
    } catch {
      // fall through to bearer
    }
  }

  // 2) Fallback to Bearer ID token (revocation-aware)
  const tok = bearer(req);
  if (tok) {
    try {
      const d = await adminAuth.verifyIdToken(tok, true);
      return {
        uid: d.uid,
        email: d.email ?? undefined,
        name: d.name ?? undefined,
        picture: d.picture ?? undefined,
      };
    } catch {
      // fall through to null
    }
  }
  return null;
}

const Body = z.object({
  uid: z.string().min(10, 'uid is required'),
  email: z.string().email(),
  isBusiness: z.boolean().optional().default(false),

  firstName: z.string().optional().nullable(),
  lastName: z.string().optional().nullable(),
  companyName: z.string().optional().nullable(),

  handleBase: z.string().optional().nullable(),
  photoURL: z.string().url().optional().nullable(),

  // Optional canonical Firestore doc id
  userId: z
    .string()
    .min(3)
    .max(40)
    .regex(USER_ID_REGEX, 'userId must match /^[a-z0-9_-]{3,40}$/')
    .optional()
    .nullable(),
});

export async function POST(req: NextRequest) {
  try {
    // 🔹 Make health check non-fatal
    try {
      await ensureAdminReady();
    } catch (e) {
      console.warn('[/api/auth/signup] ensureAdminReady failed, continuing anyway:', e);
      // We still attempt to proceed; if admin is truly broken,
      // the later Firestore calls will surface it.
    }

    // 🔹 Must be authenticated (session cookie or Bearer ID token)
    let claims: Awaited<ReturnType<typeof decodeAuth>> | null = null;
    try {
      claims = await decodeAuth(req);
    } catch (e) {
      console.error('[/api/auth/signup] decodeAuth threw:', e);
      return NextResponse.json(
        { success: false, message: 'Unauthorized: failed to decode auth token.' },
        { status: 401, headers: baseHeaders }
      );
    }

    if (!claims) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: missing/invalid session or token.' },
        { status: 401, headers: baseHeaders }
      );
    }

    const { adminDb } = getFirebaseAdmin();

    // Parse / validate body
    const raw = await req.json().catch(() => ({}));
    const parsed = Body.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: 'Invalid payload.', issues: parsed.error.flatten() },
        { status: 400, headers: baseHeaders }
      );
    }
    const body = parsed.data;

    // Body.uid must match the authenticated user
    if (body.uid !== claims.uid) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: body.uid must match authenticated user.' },
        { status: 403, headers: baseHeaders }
      );
    }

    // Trust email from token if present
    const email = claims.email || body.email;
    if (!email) {
      return NextResponse.json(
        { success: false, message: 'Email is required (not found on token or body).' },
        { status: 400, headers: baseHeaders }
      );
    }

    // Normalize inputs
    const requestedUserId = normalizeUserId(body.userId ?? null);
    const safeHandleBase = sanitizeHandleBase(body.handleBase ?? null);

    if (body.userId && !requestedUserId) {
      return NextResponse.json(
        { success: false, message: 'userId must match /^[a-z0-9_-]{3,40}$/' },
        { status: 400, headers: baseHeaders }
      );
    }

    // Prevent duplicates / takeover:
    // 1) If a profile already exists under requested userId, ensure it belongs to this uid
    if (requestedUserId) {
      const existingByRequested = await adminDb
        .collection(USER_PROFILE_COLLECTION)
        .doc(requestedUserId)
        .get();

      if (existingByRequested.exists) {
        const data = existingByRequested.data() || {};
        const ownerUid = data.uid as string | undefined;

        if (ownerUid && ownerUid !== claims.uid) {
          // Someone else owns this userId
          return NextResponse.json(
            { success: false, message: 'Requested userId is already taken.' },
            { status: 409, headers: baseHeaders }
          );
        }

        // If it already belongs to this uid, treat as idempotent success
        return NextResponse.json(
          {
            success: true,
            message: 'User profile already exists.',
            uid: claims.uid,
            handle: (data as any).handle ?? null,
            userId: existingByRequested.id,
          },
          { status: 200, headers: baseHeaders }
        );
      }
    }

    // 2) If any profile exists with uid == claims.uid, return idempotent success
    const existingUserId = await getUserIdByUid(claims.uid);
    if (existingUserId) {
      const existing = await adminDb.collection(USER_PROFILE_COLLECTION).doc(existingUserId).get();
      const data = existing.data() || {};
      return NextResponse.json(
        {
          success: true,
          message: 'User profile already exists.',
          uid: claims.uid,
          handle: (data as any).handle ?? null,
          userId: existingUserId,
        },
        { status: 200, headers: baseHeaders }
      );
    }

    // Create the profile (userId-first; service falls back to uid if not provided)
    const result = await createUserProfile({
      uid: claims.uid,
      email,
      isBusiness: !!body.isBusiness,
      firstName: body.firstName ?? null,
      lastName: body.lastName ?? null,
      companyName: body.companyName ?? null,
      photoURL: body.photoURL ?? claims.picture ?? null,
      handleBase: safeHandleBase,
      userId: requestedUserId, // may be null; service will fallback to uid
    });

    if (!result.success) {
      return NextResponse.json(
        { success: false, message: String(result.message || 'Failed to create user profile.') },
        { status: 400, headers: baseHeaders }
      );
    }

    // Set Auth claims + mirror to Firestore (bumps claimsVersion)
    if (body.isBusiness) {
      await setUserBusinessClaims(claims.uid, {
        role: 'business-admin',
        businessVerified: false,
      });
    }

    // Prefer the service's canonical userId (it may sanitize or generate)
    const canonicalUserId = (result as any)?.userId || requestedUserId || claims.uid;

    return NextResponse.json(
      {
        success: true,
        message: 'User profile created.',
        uid: claims.uid,
        handle: result.handle ?? null,
        role: body.isBusiness ? 'business' : 'user',
        isBusiness: !!body.isBusiness,
        userId: canonicalUserId,
      },
      { status: 200, headers: baseHeaders }
    );
  } catch (error: any) {
    console.error('[/api/auth/signup] Error:', error?.stack || error);
    return NextResponse.json(
      { success: false, message: 'Internal server error.' },
      { status: 500, headers: baseHeaders }
    );
  }
}
