// src/app/api/users/[id]/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { getFirebaseAdmin, ensureAdminReady } from '@/lib/firebase-admin';
import { USER_PROFILE_COLLECTION } from '@/lib/constants';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const baseHeaders = {
  'Cache-Control': 'no-store',
  Vary: 'Cookie, Authorization',
} as const;

function json(body: any, status = 200) {
  return NextResponse.json(body, { status, headers: baseHeaders });
}

function safeMillis(v: any): number | null {
  try {
    if (v && typeof v.toMillis === 'function') {
      return v.toMillis();
    }
  } catch {
    // ignore and fall through
  }
  return null;
}

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const id = params.id?.trim();
    if (!id) {
      console.warn('[GET /api/users/[id]] missing id param', params);
      return json({ ok: false, reason: 'missing_id' }, 400);
    }

    console.log('[GET /api/users/[id]] ensureAdminReady:start for id', id);
    await ensureAdminReady();
    console.log('[GET /api/users/[id]] ensureAdminReady:ok');

    const { adminDb } = getFirebaseAdmin();
    const col = USER_PROFILE_COLLECTION || 'users';

    const snap = await adminDb.collection(col).doc(id).get();

    // If the user document doesn't exist yet, return a minimal shell profile
    if (!snap.exists) {
      console.warn('[GET /api/users/[id]] not_found for id', id);

      const profile = {
        id,
        uid: id,
        exists: false,
        profileComplete: false,
      };

      return json({ ok: true, profile }, 200);
    }

    const data = snap.data() || {};

    const profile = {
      id: snap.id,
      ...data,
      // Safely convert Firestore Timestamp fields if present
      createdAt: safeMillis((data as any).createdAt),
      updatedAt: safeMillis((data as any).updatedAt),
    };

    return json({ ok: true, profile }, 200);
  } catch (error: any) {
    const msg = error?.message || String(error);
    console.error('[GET /api/users/[id]] error:', msg);
    if (error?.code === 'permission-denied') {
      return json({ ok: false, reason: 'permission_denied' }, 403);
    }
    return json({ ok: false, reason: 'internal_error' }, 500);
  }
}
