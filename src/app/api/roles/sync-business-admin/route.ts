// src/app/api/roles/sync-business-admin/route.ts
import { NextResponse, type NextRequest } from 'next/server';
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import { grantBusinessAdmin } from '@/lib/roles';
import { FieldValue } from 'firebase-admin/firestore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const COLLECTION = 'business_applications'; // ✅ canonical

const noStore = {
  'Cache-Control': 'no-store' as const,
  Vary: 'Authorization' as const,
};

function alreadyBusinessAdmin(decoded: any): boolean {
  const roles = Array.isArray(decoded?.roles) ? decoded.roles : [];
  return decoded?.businessAdmin === true || roles.includes('business-admin');
}

export async function POST(req: NextRequest) {
  try {
    await ensureAdminReady();
    const { adminAuth, adminDb } = getFirebaseAdmin();

    // Auth (Bearer required)
    const auth = req.headers.get('authorization') || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!token) {
      return NextResponse.json(
        { error: 'Missing Bearer token' },
        { status: 401, headers: noStore }
      );
    }

    // Revocation-aware; loads custom claims
    const decoded = await adminAuth.verifyIdToken(token, true).catch(() => null);
    if (!decoded?.uid) {
      return NextResponse.json(
        { error: 'Invalid token' },
        { status: 401, headers: noStore }
      );
    }
    const uid = decoded.uid;

    // Fast path: already granted
    if (alreadyBusinessAdmin(decoded)) {
      return NextResponse.json(
        { ok: true, alreadyGranted: true, shouldRefreshToken: false },
        { status: 200, headers: noStore }
      );
    }

    // Server-of-record: must have an approved application
    const q = await adminDb
      .collection(COLLECTION)
      .where('userId', '==', uid)
      .where('status', 'in', ['approved', 'auto_approved'])
      .limit(1)
      .get();

    if (q.empty) {
      return NextResponse.json(
        { ok: false, reason: 'No approved applications' },
        { status: 400, headers: noStore }
      );
    }

    // Grant role/claim
    await grantBusinessAdmin(uid);

    // Audit (best-effort)
    try {
      await adminDb.collection('auditLogs').add({
        type: 'businessAdminSynced',
        userId: uid,
        by: 'api:user',
        applicationId: q.docs[0].id,
        at: FieldValue.serverTimestamp(),
      });
    } catch {
      // ignore audit failures
    }

    // Ask client to refresh token to pick up new claims immediately
    return NextResponse.json(
      { ok: true, alreadyGranted: false, shouldRefreshToken: true },
      { status: 200, headers: noStore }
    );
  } catch (e: any) {
    // eslint-disable-next-line no-console
    console.error('[roles.sync-business-admin] error', e);
    return NextResponse.json(
      { error: e?.message ?? 'Internal error' },
      { status: 500, headers: noStore }
    );
  }
}
