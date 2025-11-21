// src/app/api/users/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { USER_PROFILE_COLLECTION } from '@/lib/constants';
import { HANDLE_REGEX, normalizeHandleInput } from '@/lib/handle';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const HANDLES_COLLECTION = 'handles';
const MAX_HANDLE_ATTEMPTS = 500;

// Optional reserve-lists. Keep empty or add entries like 'admin', 'support', etc.
const RESERVED_IDS = new Set<string>([]);
const RESERVED_HANDLE_PREFIXES = new Set<string>([]);

const baseHeaders = {
  'Cache-Control': 'no-store',
  Vary: 'Cookie, Authorization',
} as const;

const CreateProfileSchema = z.object({
  /** Canonical Firestore doc id (userId-first). Lowercased server-side. */
  id: z
    .string()
    .min(3, 'id required')
    .max(40, 'id too long')
    .regex(/^[a-z0-9_-]{3,40}$/, 'invalid id'),
  email: z.string().email(),
  name: z.string().min(1, 'name required').max(120, 'name too long'),
  handleBase: z.string().optional(),
});

/** Use the same cookie candidates as other /api/auth/* endpoints. */
function cookieCandidates(): string[] {
  const explicit = process.env.SESSION_COOKIE_NAME?.trim();
  return explicit
    ? [explicit, '__Host-session', 'session', '__session']
    : ['__Host-session', 'session', '__session'];
}

/** Try session cookie first, then Bearer ID token (both revocation-aware). */
async function getRequesterUid(
  req: NextRequest,
  adminAuth: ReturnType<typeof getFirebaseAdmin>['adminAuth']
): Promise<string | null> {
  // 1) Session cookie (revocation-aware)
  for (const name of cookieCandidates()) {
    const v = req.cookies.get(name)?.value;
    if (!v) continue;
    try {
      const d = await adminAuth.verifySessionCookie(v, true);
      if (d?.uid) return d.uid;
    } catch {
      /* ignore and fall back */
    }
  }

  // 2) Bearer ID token (revocation-aware)
  const authHeader = req.headers.get('authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) {
      try {
        const d = await adminAuth.verifyIdToken(token, true);
        if (d?.uid) return d.uid;
      } catch {
        /* ignore */
      }
    }
  }

  return null;
}

function sanitizeName(input: string): string {
  // Collapse all whitespace runs to single spaces and trim
  return input.replace(/\s+/g, ' ').trim();
}

function chooseHandleStart({
  handleBase,
  name,
  email,
}: {
  handleBase?: string;
  name: string;
  email: string;
}) {
  const emailLocal = (email.split('@')[0] || '').trim();
  return (
    normalizeHandleInput(handleBase ?? '') ||
    normalizeHandleInput(name) ||
    normalizeHandleInput(emailLocal) ||
    'user'
  );
}

function violatesReservedHandlePrefixes(candidate: string): boolean {
  for (const p of RESERVED_HANDLE_PREFIXES) {
    if (p && candidate.startsWith(p)) return true;
  }
  return false;
}

export async function POST(request: NextRequest) {
  try {
    await ensureAdminReady();
    const { adminDb, adminAuth } = getFirebaseAdmin();

    const col = USER_PROFILE_COLLECTION || 'users';

    // Auth required
    const requesterUid = await getRequesterUid(request, adminAuth);
    if (!requesterUid) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: missing or invalid session/token.' },
        { status: 401, headers: baseHeaders }
      );
    }

    // Parse + validate input
    const raw = await request.json().catch(() => ({}));
    const parsed = CreateProfileSchema.safeParse(raw);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => i.message).join(', ');
      return NextResponse.json(
        { success: false, message: msg },
        { status: 400, headers: baseHeaders }
      );
    }

    // Normalize inputs
    const userId = parsed.data.id.trim().toLowerCase(); // canonical doc id
    const email = parsed.data.email.trim().toLowerCase();
    const name = sanitizeName(parsed.data.name);
    const handleStart = chooseHandleStart({
      handleBase: parsed.data.handleBase,
      name,
      email,
    });

    if (RESERVED_IDS.has(userId)) {
      return NextResponse.json(
        { success: false, message: 'This ID is reserved.' },
        { status: 409, headers: baseHeaders }
      );
    }

    // Guard: ensure this uid does not already have a profile under a different id
    const existingByUidSnap = await adminDb
      .collection(USER_PROFILE_COLLECTION)
      .where('uid', '==', requesterUid)
      .limit(1)
      .get();

    if (!existingByUidSnap.empty && existingByUidSnap.docs[0].id !== userId) {
      const existingId = existingByUidSnap.docs[0].id;
      return NextResponse.json(
        {
          success: false,
          message: 'A profile already exists for this account.',
          existingId,
        },
        { status: 409, headers: baseHeaders }
      );
    }

    // Create idempotently + reserve unique handle
    const { chosenHandle, existed } = await adminDb.runTransaction(async (tx) => {
      const userRef = adminDb.collection(col).doc(userId);
      const existing = await tx.get(userRef);

      if (existing.exists) {
        const data = existing.data() || {};
        const existingUid = (data.uid as string | undefined) || null;

        // Someone else owns this id → conflict
        if (existingUid && existingUid !== requesterUid) {
          throw Object.assign(new Error('id already in use'), { code: 'ID_CONFLICT' });
        }

        // If already has a handle, touch updatedAt, return it (idempotent)
        const existingHandle = (data.handle as string | undefined) || null;
        if (existingHandle) {
          tx.update(userRef, { updatedAt: FieldValue.serverTimestamp() });
          return { chosenHandle: existingHandle, existed: true };
        }
      }

      // Find first available handle: start, start1, start2, ...
      let chosen: string | undefined;
      for (let n = 0; n <= MAX_HANDLE_ATTEMPTS; n++) {
        const candidate = n === 0 ? handleStart : `${handleStart}${n}`;
        if (!HANDLE_REGEX.test(candidate)) continue;
        if (violatesReservedHandlePrefixes(candidate)) continue;

        const handleRef = adminDb.collection(HANDLES_COLLECTION).doc(candidate);
        const handleSnap = await tx.get(handleRef);
        if (!handleSnap.exists) {
          // Reserve with the authenticated UID (not the doc id)
          tx.set(handleRef, { uid: requesterUid, createdAt: FieldValue.serverTimestamp() });
          chosen = candidate;
          break;
        } else {
          // If already reserved by this uid, accept it (repair/idempotent)
          const reservedBy = (handleSnap.data()?.uid as string | undefined) || '';
          if (reservedBy === requesterUid) {
            chosen = candidate;
            break;
          }
        }
      }

      if (!chosen) {
        throw Object.assign(new Error('Exhausted handle attempts'), {
          code: 'HANDLE_EXHAUSTED',
        });
      }

      const now = FieldValue.serverTimestamp();

      if (existing.exists) {
        // Existing doc for requester → set missing bits only, do not clobber
        tx.set(
          userRef,
          {
            handle: chosen,
            updatedAt: now,
          },
          { merge: true }
        );
        return { chosenHandle: chosen, existed: true };
      } else {
        // Create new profile (userId-first)
        tx.set(
          userRef,
          {
            // identifiers
            id: userId, // canonical Firestore doc id
            uid: requesterUid, // authenticated Firebase Auth uid
            email,
            name,
            handle: chosen, // stored WITHOUT '@'

            // basic role flags (UI-level; authorization uses claims/rules)
            role: 'user',
            isBusiness: false,
            businessVerified: false,

            // images
            avatarUrl: null,
            photoURL: null,

            // profile fields
            bio: null,
            interests: [],

            // location
            location: null,
            city: null,
            state: null,
            country: null,
            dateOfBirth: null,

            // socials (stable object shape)
            socialLinks: {
              instagram: null,
              facebook: null,
              x: null,
              linkedin: null,
            },

            // followables
            pinnedWallSlugs: [],
            followedWallSlugs: [],

            // claims sync (allow client to refresh when server bumps)
            claimsVersion: 0,

            // timestamps
            createdAt: now,
            updatedAt: now,
          },
          { merge: false }
        );
        return { chosenHandle: chosen, existed: false };
      }
    });

    const status = existed ? 200 : 201;
    return NextResponse.json(
      { success: true, profile: { id: userId, email, name, handle: chosenHandle } },
      { status, headers: baseHeaders }
    );
  } catch (error: any) {
    // Map a couple of expected conflict errors to 409
    const rawMsg =
      typeof error?.message === 'string' ? error.message : 'Internal server error.';
    const code = error?.code as string | undefined;

    let status = 500;
    if (code === 'ID_CONFLICT' || rawMsg.includes('id already in use')) status = 409;
    if (code === 'HANDLE_EXHAUSTED' || rawMsg.includes('Exhausted handle attempts'))
      status = 409;

    console.error('[POST /api/users] Error creating user profile:', error);
    return NextResponse.json(
      { success: false, message: rawMsg },
      { status, headers: baseHeaders }
    );
  }
}
