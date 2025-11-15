// src/app/api/users/[id]/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { getFirebaseAdmin, ensureAdminReady } from '@/lib/firebase-admin';
import { USER_PROFILE_COLLECTION } from '@/lib/constants';
import { toSerializable } from '@/lib/serialize';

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

    if (!snap.exists) {
      console.warn('[GET /api/users/[id]] not_found for id', id);
      return json({ ok: false, reason: 'not_found' }, 404);
    }

    const data = snap.data() || {};
    const profile = toSerializable({ id: snap.id, ...data });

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
