// src/app/api/walls/[slug]/follow/route.ts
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

function normalizeSlug(raw?: string) {
  const s = (raw ?? '').trim().toLowerCase();
  // keep liberal but bounded; your walls use slug strings like "trail-activities"
  const ok = s.length > 0 && s.length <= 120 && /^[a-z0-9-]+$/.test(s);
  return ok ? s : null;
}

async function getId(req: NextRequest): Promise<string | null> {
  const user = await getAuthUserFromRequest(req);
  return (user as any)?.id ?? (user as any)?.uid ?? null; // ID-first, tolerate uid
}

export async function GET(req: NextRequest, { params }: { params: { slug: string } }) {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    const id = await getId(req);
    if (!id) {
      return safeJson({ error: 'Unauthorized' }, { status: 401, headers: baseHeaders });
    }

    const slug = normalizeSlug(params.slug);
    if (!slug) {
      return safeJson({ error: 'Invalid slug' }, { status: 400, headers: baseHeaders });
    }

    const docRef = adminDb.collection('users').doc(id).collection('followedWalls').doc(slug);
    const doc = await docRef.get();

    return safeJson({ following: doc.exists }, { status: 200, headers: baseHeaders });
  } catch (e) {
    console.error('[GET /api/walls/:slug/follow] error:', e);
    return safeJson({ error: 'Internal error' }, { status: 500, headers: baseHeaders });
  }
}

export async function POST(req: NextRequest, { params }: { params: { slug: string } }) {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    const id = await getId(req);
    if (!id) {
      return safeJson({ error: 'Unauthorized' }, { status: 401, headers: baseHeaders });
    }

    const slug = normalizeSlug(params.slug);
    if (!slug) {
      return safeJson({ error: 'Invalid slug' }, { status: 400, headers: baseHeaders });
    }

    const docRef = adminDb.collection('users').doc(id).collection('followedWalls').doc(slug);
    await docRef.set(
      {
        slug,
        followedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

    return safeJson({ success: true }, { status: 201, headers: baseHeaders });
  } catch (e) {
    console.error('[POST /api/walls/:slug/follow] error:', e);
    return safeJson({ error: 'Internal error' }, { status: 500, headers: baseHeaders });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { slug: string } }) {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    const id = await getId(req);
    if (!id) {
      return safeJson({ error: 'Unauthorized' }, { status: 401, headers: baseHeaders });
    }

    const slug = normalizeSlug(params.slug);
    if (!slug) {
      return safeJson({ error: 'Invalid slug' }, { status: 400, headers: baseHeaders });
    }

    const docRef = adminDb.collection('users').doc(id).collection('followedWalls').doc(slug);
    await docRef.delete();

    return safeJson({ success: true }, { status: 200, headers: baseHeaders });
  } catch (e) {
    console.error('[DELETE /api/walls/:slug/follow] error:', e);
    return safeJson({ error: 'Internal error' }, { status: 500, headers: baseHeaders });
  }
}
