// src/app/api/walls/[slug]/pin/route.ts
import { safeJson } from '@/lib/safe-json';
import { type NextRequest } from 'next/server';
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { getAuthUserFromRequest } from '@/lib/auth-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const baseHeaders = {
  'Cache-Control': 'no-store',
  Vary: 'Cookie, Authorization',
} as const;

function getId(u: any): string | null {
  return (u?.id as string) || (u?.uid as string) || null; // ID-first, tolerate uid
}

function normalizeSlug(raw?: string) {
  const s = (raw ?? '').trim().toLowerCase();
  // liberal but bounded; walls use kebab slugs like "trail-activities"
  const ok = s.length > 0 && s.length <= 120 && /^[a-z0-9-]+$/.test(s);
  return ok ? s : null;
}

export async function GET(req: NextRequest, { params }: { params: { slug: string } }) {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    const user = await getAuthUserFromRequest(req);
    const id = getId(user);
    if (!id) {
      return safeJson({ error: 'Unauthorized' }, { status: 401, headers: baseHeaders });
    }

    const slug = normalizeSlug(params.slug);
    if (!slug) {
      return safeJson({ error: 'Invalid slug' }, { status: 400, headers: baseHeaders });
    }

    const snap = await adminDb.collection('users').doc(id).get();
    const data = snap.data() as any | undefined;
    const pinned = Array.isArray(data?.pinnedWallSlugs)
      ? (data!.pinnedWallSlugs as string[])
      : [];

    return safeJson({ pinned: pinned.includes(slug) }, { status: 200, headers: baseHeaders });
  } catch (e) {
    console.error('[GET /api/walls/:slug/pin] error:', e);
    return safeJson({ error: 'Internal error' }, { status: 500, headers: baseHeaders });
  }
}

export async function POST(req: NextRequest, { params }: { params: { slug: string } }) {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    const user = await getAuthUserFromRequest(req);
    const id = getId(user);
    if (!id) {
      return safeJson({ error: 'Unauthorized' }, { status: 401, headers: baseHeaders });
    }

    const slug = normalizeSlug(params.slug);
    if (!slug) {
      return safeJson({ error: 'Invalid slug' }, { status: 400, headers: baseHeaders });
    }

    await adminDb.collection('users').doc(id).set(
      { pinnedWallSlugs: FieldValue.arrayUnion(slug) },
      { merge: true },
    );

    return safeJson({ success: true }, { status: 201, headers: baseHeaders });
  } catch (e) {
    console.error('[POST /api/walls/:slug/pin] error:', e);
    return safeJson({ error: 'Internal error' }, { status: 500, headers: baseHeaders });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { slug: string } }) {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    const user = await getAuthUserFromRequest(req);
    const id = getId(user);
    if (!id) {
      return safeJson({ error: 'Unauthorized' }, { status: 401, headers: baseHeaders });
    }

    const slug = normalizeSlug(params.slug);
    if (!slug) {
      return safeJson({ error: 'Invalid slug' }, { status: 400, headers: baseHeaders });
    }

    await adminDb.collection('users').doc(id).set(
      { pinnedWallSlugs: FieldValue.arrayRemove(slug) },
      { merge: true },
    );

    return safeJson({ success: true }, { status: 200, headers: baseHeaders });
  } catch (e) {
    console.error('[DELETE /api/walls/:slug/pin] error:', e);
    return safeJson({ error: 'Internal error' }, { status: 500, headers: baseHeaders });
  }
}
