// src/app/api/squads/upload/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { adminStorage, adminAuth } from '@/lib/firebase-admin';
import { nanoid } from 'nanoid';
import { randomUUID } from 'crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const MAX_BYTES = 7 * 1024 * 1024; // 7 MB
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);

// Exact buckets (single-segment directories)
const DEST_DIRS = new Set(['post-images', 'avatars', 'banners']);

// Prefix allowlist for group assets (must be second-level exactly: groups/squads or groups/ventures)
const DEST_PREFIXES = ['groups/squads', 'groups/ventures'] as const;

const noStore = { 'Cache-Control': 'no-store' } as const;

function extFromType(type: string, fallback = ''): string {
  switch (type) {
    case 'image/jpeg': return '.jpg';
    case 'image/png':  return '.png';
    case 'image/webp': return '.webp';
    case 'image/gif':  return '.gif';
    case 'image/avif': return '.avif';
    default:           return fallback;
  }
}

function bearer(req: NextRequest): string | null {
  const authz = req.headers.get('authorization') || '';
  const m = authz.match(/^Bearer\s+(.+)$/i);
  return m?.[1]?.trim() || null;
}

async function resolveId(req: NextRequest): Promise<string | null> {
  // 1) Firebase session cookie
  const session = cookies().get('session')?.value;
  if (session) {
    try {
      const decoded = await adminAuth.verifySessionCookie(session, true);
      return decoded.uid;
    } catch {}
  }
  // 2) Bearer Firebase ID token
  const tok = bearer(req);
  if (tok) {
    try {
      const decoded = await adminAuth.verifyIdToken(tok, true);
      return decoded.uid;
    } catch {}
  }
  return null;
}

/** Validate destination root. Allows:
 *   - exact: "post-images", "avatars", "banners"
 *   - group prefixes: "groups/squads", "groups/ventures"
 * Caller will append the rest of the object path; this only validates the root directory/prefix.
 */
function isAllowedDestinationRoot(root: string): boolean {
  if (!root) return false;
  if (DEST_DIRS.has(root)) return true;
  // strictly allow only these *exact* two-level prefixes (no deeper/shorter)
  return DEST_PREFIXES.includes(root as (typeof DEST_PREFIXES)[number]);
}

/** Quick extra sanity check to avoid accidental traversal-y segments */
function hasUnsafeSegments(...parts: string[]): boolean {
  return parts.some(p => p.includes('..') || p.startsWith('/') || p.endsWith('/'));
}

export async function POST(req: NextRequest) {
  try {
    if (!adminStorage) {
      return NextResponse.json({ message: 'Storage not initialized' }, { status: 500, headers: noStore });
    }

    // ---- Auth
    const id = await resolveId(req);
    if (!id) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401, headers: noStore });
    }

    // ---- Parse form
    const form = await req.formData();
    const file = form.get('file');
    const destinationRoot = String(form.get('destinationPath') || '').trim(); // e.g. "groups/squads" or "avatars"

    if (!(file instanceof File)) {
      return NextResponse.json({ message: 'Missing file' }, { status: 400, headers: noStore });
    }
    if (!isAllowedDestinationRoot(destinationRoot)) {
      return NextResponse.json({ message: 'Invalid destinationPath' }, { status: 400, headers: noStore });
    }

    const type = file.type || '';
    const size = file.size ?? 0;
    if (!ALLOWED_MIME.has(type)) {
      return NextResponse.json({ message: 'Unsupported file type' }, { status: 415, headers: noStore });
    }
    if (size > MAX_BYTES) {
      return NextResponse.json({ message: 'File too large' }, { status: 413, headers: noStore });
    }

    const now = new Date();
    const year = now.getUTCFullYear();
    const month = String(now.getUTCMonth() + 1).padStart(2, '0');

    const nameExt = (file.name && /\.[a-z0-9]+$/i.test(file.name)) ? file.name.match(/\.[a-z0-9]+$/i)![0] : '';
    const ext = extFromType(type, nameExt);

    // Path components (ID-first under allowed root)
    if (hasUnsafeSegments(destinationRoot, id, String(year), month)) {
      return NextResponse.json({ message: 'Invalid path segments' }, { status: 400, headers: noStore });
    }

    const objectPath = `${destinationRoot}/${id}/${year}/${month}/${nanoid()}${ext}`;

    const bucket = adminStorage.bucket();
    const gcsFile = bucket.file(objectPath);
    const buffer = Buffer.from(await file.arrayBuffer());

    // Non-expiring Firebase download token
    const downloadToken = randomUUID();

    await gcsFile.save(buffer, {
      resumable: false,
      metadata: {
        contentType: type,
        cacheControl: 'public, max-age=31536000, immutable',
        metadata: {
          firebaseStorageDownloadTokens: downloadToken,
        },
      },
    });

    const url = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(objectPath)}?alt=media&token=${downloadToken}`;

    return NextResponse.json({ url, path: objectPath, contentType: type }, { status: 201, headers: noStore });
  } catch (err: any) {
    if (err?.code === 'auth/invalid-id-token' || err?.code === 'auth/argument-error') {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401, headers: noStore });
    }
    console.error('❌ Upload API Error:', err);
    return NextResponse.json({ message: 'Upload failed.' }, { status: 500, headers: noStore });
  }
}
