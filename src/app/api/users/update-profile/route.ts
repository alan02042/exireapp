// src/app/api/users/update-profile/route.ts
import { safeJson } from '@/lib/safe-json';
import { NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { uploadImage } from '@/services/storage-service';
import type { UserProfile, SocialLinks } from '@/types/user';
import { updateUserProfile, getUserIdByUid } from '@/services/user-service';
import { moderateText } from '@/services/content-service';
import { validateUserProfileUpdates } from '@/lib/validators/user-profile-validator';
import { Buffer } from 'node:buffer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const MAX_BYTES = 7 * 1024 * 1024;

// Align with client: allow HEIC/HEIF if the UI does
const ALLOWED_MIME = new Set<string>([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/heic',
  'image/heif',
]);

const baseHeaders = {
  'Cache-Control': 'no-store',
  Vary: 'Cookie, Authorization',
} as const;

/** Keep cookie names consistent with other auth routes */
function cookieCandidates(): string[] {
  const explicit = process.env.SESSION_COOKIE_NAME?.trim();
  // Prefer explicit if set, then __Host-session (host-only), then plain 'session'
  return explicit ? [explicit, '__Host-session', 'session'] : ['__Host-session', 'session'];
}

function bearer(req: NextRequest): string | null {
  const m = (req.headers.get('authorization') || '').match(/^Bearer\s+(.+)$/i);
  return m?.[1]?.trim() || null;
}

type DecodedWithCanonical = { uid: string | null; userId?: string | null };

async function verifySessionCookie(
  adminAuth: ReturnType<typeof getFirebaseAdmin>['adminAuth']
): Promise<DecodedWithCanonical | null> {
  for (const name of cookieCandidates()) {
    const v = cookies().get(name)?.value;
    if (!v) continue;
    try {
      const d = await adminAuth.verifySessionCookie(v, true);
      const anyD = d as any;
      return {
        uid: d?.uid ?? null,
        userId:
          typeof anyD?.userId === 'string' && anyD.userId.trim()
            ? (anyD.userId as string)
            : null,
      };
    } catch {
      /* try next cookie */
    }
  }
  return null;
}

async function verifyBearer(
  req: NextRequest,
  adminAuth: ReturnType<typeof getFirebaseAdmin>['adminAuth']
): Promise<DecodedWithCanonical | null> {
  const tok = bearer(req);
  if (!tok) return null;
  try {
    const d = await adminAuth.verifyIdToken(tok, true);
    const anyD = d as any;
    return {
      uid: d?.uid ?? null,
      userId:
        typeof anyD?.userId === 'string' && anyD.userId.trim()
          ? (anyD.userId as string)
          : null,
    };
  } catch {
    return null;
  }
}

async function resolveAuth(
  req: NextRequest,
  adminAuth: ReturnType<typeof getFirebaseAdmin>['adminAuth']
): Promise<DecodedWithCanonical | null> {
  return (await verifySessionCookie(adminAuth)) || (await verifyBearer(req, adminAuth));
}

/** Map an Auth uid → canonical userId (doc id). */
async function resolveCanonicalUserId(
  uid: string,
  claimedUserId?: string | null
): Promise<string | null> {
  // Prefer canonical id from claims when present (avoids extra read)
  if (claimedUserId && claimedUserId.trim()) return claimedUserId.trim();
  const userId = await getUserIdByUid(uid);
  return userId || null;
}

function normalizeHttps(url: string): string | null {
  const trimmed = (url || '').trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    if (!/^https?:$/.test(u.protocol)) return null;
    return u.toString();
  } catch {
    return null;
  }
}

async function convertAndUploadFile(file: File, destinationPath: string): Promise<string> {
  if (!ALLOWED_MIME.has(file.type)) throw new Error('Unsupported image format.');
  if (file.size > MAX_BYTES) throw new Error('Image too large (max 7MB).');

  const arrayBuffer = await file.arrayBuffer();

  return uploadImage({
    fileData: Buffer.from(arrayBuffer), // ✅ send a Buffer
    fileName: file.name,
    contentType: file.type,
    destinationPath, // e.g. 'avatars/<userId>/original'
  });
}

export async function POST(req: NextRequest) {
  try {
    await ensureAdminReady();
    const { adminAuth } = getFirebaseAdmin();

    // Auth (uid + maybe canonical userId claim)
    const decoded = await resolveAuth(req, adminAuth);
    const uid = decoded?.uid ?? null;
    if (!uid) {
      return safeJson(
        { success: false, message: 'Unauthorized: No valid session or token' },
        { status: 401, headers: baseHeaders }
      );
    }

    // Canonical userId
    const userId = await resolveCanonicalUserId(uid, decoded?.userId ?? null);
    if (!userId) {
      return safeJson(
        { success: false, message: 'Profile not found for this user. Complete signup first.' },
        { status: 404, headers: baseHeaders }
      );
    }

    // Parse form
    const formData = await req.formData();

    // Disallow handle changes here
    if (formData.has('handle')) {
      return safeJson(
        {
          success: false,
          message: 'Handle cannot be changed here. Use PATCH /api/users/handle.',
        },
        { status: 400, headers: baseHeaders }
      );
    }

    // Optional: reject attempts to update a different user (accept both userId and legacy userid)
    const formUserId =
      (formData.get('userId') as string | null) ??
      (formData.get('userid') as string | null) ??
      null;
    if (formUserId && formUserId !== userId) {
      return safeJson(
        { success: false, message: 'Forbidden: User ID mismatch' },
        { status: 403, headers: baseHeaders }
      );
    }

    // Text fields (only include keys that were actually present)
    const name = (formData.get('name') as string | null) ?? null;
    const location = (formData.get('location') as string) || '';
    const city = (formData.get('city') as string) || '';
    const state = (formData.get('state') as string) || '';
    const country = (formData.get('country') as string) || '';
    const dateOfBirth = (formData.get('dateOfBirth') as string) || '';
    const bio = (formData.get('bio') as string) || '';

    // Social links as a partial patch (emit dot-paths to avoid wiping untouched keys)
    const socialsPatch: Partial<SocialLinks> = {};
    if (formData.has('instagramUrl'))
      socialsPatch.instagram = normalizeHttps(
        ((formData.get('instagramUrl') as string) || '')
      );
    if (formData.has('facebookUrl'))
      socialsPatch.facebook = normalizeHttps(
        ((formData.get('facebookUrl') as string) || '')
      );
    if (formData.has('xUrl'))
      socialsPatch.x = normalizeHttps(((formData.get('xUrl') as string) || ''));
    if (formData.has('linkedinUrl'))
      socialsPatch.linkedin = normalizeHttps(
        ((formData.get('linkedinUrl') as string) || '')
      );

    // Files: avatar only (seasonal banner is Exire-controlled)
    const profileImageFile =
      (formData.get('profileImageFile') as File | null) ||
      (formData.get('avatar') as File | null) ||
      null;

    // Upload first to include URL in the update
    let avatarUrl: string | undefined;
    if (profileImageFile) {
      try {
        avatarUrl = await convertAndUploadFile(
          profileImageFile,
          `avatars/${userId}/original`
        );
      } catch (e: any) {
        const msg = e?.message || 'Failed to upload image';
        const status = /Unsupported image format/i.test(msg)
          ? 415
          : /too large/i.test(msg)
          ? 413
          : 400;
        return safeJson(
          { success: false, message: msg },
          { status, headers: baseHeaders }
        );
      }
    }

    // Best-effort moderation for bio — do not block if the moderation service fails
    if (formData.has('bio') && bio) {
      try {
        const mod = await moderateText(bio);
        const allowed = (mod as any)?.allowed ?? (mod as any)?.isSafe ?? true;
        if (!allowed) {
          const reasons =
            (mod as any)?.reasons ??
            Object.entries((mod as any)?.categories ?? {})
              .filter(([, flagged]) => flagged)
              .map(([k]) => k);
          return safeJson(
            { success: false, message: 'Bio rejected', reasons },
            { status: 400, headers: baseHeaders }
          );
        }
      } catch {
        // ignore moderation outages; continue
      }
    }

    // Normalize DoB to YYYY-MM-DD if present
    let normalizedDob: string | null = null;
    if (formData.has('dateOfBirth')) {
      const raw = dateOfBirth.trim();
      if (raw) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
          return safeJson(
            {
              success: false,
              message: 'Invalid dateOfBirth format (use YYYY-MM-DD)',
            },
            { status: 400, headers: baseHeaders }
          );
        }
        normalizedDob = raw;
      }
    }

    // Build update payload (use dot paths for socials so we don’t need a full SocialLinks object)
    const updateObject: Record<string, any> = {
      ...(formData.has('name')
        ? { name: (name ?? '').trim() || null }
        : {}),
      ...(formData.has('location') ? { location: location || null } : {}),
      ...(formData.has('city') ? { city: city || null } : {}),
      ...(formData.has('state') ? { state: state || null } : {}),
      ...(formData.has('country') ? { country: country || null } : {}),
      ...(formData.has('dateOfBirth')
        ? { dateOfBirth: normalizedDob }
        : {}),
      ...(formData.has('bio') ? { bio: bio.trim() || null } : {}),
      ...(avatarUrl ? { avatarUrl, photoURL: avatarUrl } : {}), // keep photoURL in sync
      updatedAt: FieldValue.serverTimestamp(),
    };

    if ('instagram' in socialsPatch)
      updateObject['socialLinks.instagram'] = socialsPatch.instagram ?? null;
    if ('facebook' in socialsPatch)
      updateObject['socialLinks.facebook'] = socialsPatch.facebook ?? null;
    if ('x' in socialsPatch)
      updateObject['socialLinks.x'] = socialsPatch.x ?? null;
    if ('linkedin' in socialsPatch)
      updateObject['socialLinks.linkedin'] = socialsPatch.linkedin ?? null;

    if (Object.keys(updateObject).length === 1 && 'updatedAt' in updateObject) {
      // nothing changed except our timestamp
      return safeJson(
        { success: true, message: 'Nothing to update.' },
        { status: 200, headers: baseHeaders }
      );
    }

    // Determine if this submission contains all required fields to consider the profile complete
    const hasAllRequired =
      !!(formData.get('city') as string)?.trim() &&
      !!(formData.get('state') as string)?.trim() &&
      !!(formData.get('country') as string)?.trim() &&
      !!normalizedDob;

    if (hasAllRequired) {
      updateObject.isProfileComplete = true;
    }

    // Determine if this is explicitly marked as first-time completion (deprecated; still honored)
    const isInitial =
      (formData.get('onboarding') as string) === 'true' ||
      (formData.get('initial') as string) === 'true';

    // Validate (enforces DOB format/bounds, ≥18; and requireds if onboarding)
    validateUserProfileUpdates(updateObject, { initialRequired: !!isInitial });

    // Persist
    await updateUserProfile(userId, updateObject as Partial<UserProfile>);

    return safeJson(
      {
        success: true,
        message: 'Profile updated successfully.',
        avatarUrl,
        // Optional echo for clients that want to patch local state
        profile: avatarUrl ? { avatarUrl } : undefined,
      },
      { status: 200, headers: baseHeaders }
    );
  } catch (error: any) {
    console.error('API Error updating profile:', error);
    const msg = error?.message || 'Internal server error.';
    const status =
      /Unsupported image format/i.test(msg)
        ? 415
        : /too large/i.test(msg)
        ? 413
        : /Unauthorized/i.test(msg)
        ? 401
        : /Forbidden/i.test(msg)
        ? 403
        : /not found/i.test(msg)
        ? 404
        : error?.statusCode &&
          error.statusCode >= 400 &&
          error.statusCode < 600
        ? error.statusCode
        : 500;

    return safeJson(
      { success: false, message: msg },
      { status, headers: baseHeaders }
    );
  }
}
