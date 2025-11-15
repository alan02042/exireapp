// src/app/api/businesses/[businessId]/follow/route.ts
import { NextResponse, type NextRequest } from 'next/server';
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import { getAuthUserFromRequest } from '@/lib/auth-server';
import { FieldValue } from 'firebase-admin/firestore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

function cacheOff() {
  return { 'Cache-Control': 'no-store' as const, Vary: 'Cookie, Authorization' as const };
}

async function requireBusinessExists(adminDb: FirebaseFirestore.Firestore, businessId: string) {
  const snap = await adminDb.collection('businesses').doc(businessId).get();
  return snap.exists;
}

// POST -> follow (create both docs)
export async function POST(req: NextRequest, { params }: { params: { businessId: string } }) {
  try {
    await ensureAdminReady();

    const { adminDb } = getFirebaseAdmin();

    const authed = await getAuthUserFromRequest(req, { checkRevoked: true, allowBearer: true });
    if (!authed?.id) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized' },
        { status: 401, headers: cacheOff() }
      );
    }

    const uid = authed.id;
    const businessId = String(params.businessId || '').trim();
    if (!businessId) {
      return NextResponse.json(
        { success: false, message: 'Missing businessId' },
        { status: 400, headers: cacheOff() }
      );
    }

    // Optional: ensure the business exists
    if (!(await requireBusinessExists(adminDb, businessId))) {
      return NextResponse.json(
        { success: false, message: 'Business not found' },
        { status: 404, headers: cacheOff() }
      );
    }

    const userFollowRef = adminDb
      .collection('users')
      .doc(uid)
      .collection('followingBusinesses')
      .doc(businessId);

    const bizFollowerRef = adminDb
      .collection('businesses')
      .doc(businessId)
      .collection('followers')
      .doc(uid);

    const batch = adminDb.batch();
    batch.set(userFollowRef, { createdAt: FieldValue.serverTimestamp() }, { merge: true });
    // Mirror for follower counts/rosters
    batch.set(bizFollowerRef, { createdAt: FieldValue.serverTimestamp() }, { merge: true });
    await batch.commit();

    return NextResponse.json({ success: true }, { status: 200, headers: cacheOff() });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[follow POST] error:', (err as any)?.message || err);
    return NextResponse.json(
      { success: false, message: 'Failed to follow.' },
      { status: 500, headers: cacheOff() }
    );
  }
}

// DELETE -> unfollow (delete both docs)
export async function DELETE(req: NextRequest, { params }: { params: { businessId: string } }) {
  try {
    await ensureAdminReady();

    const { adminDb } = getFirebaseAdmin();

    const authed = await getAuthUserFromRequest(req, { checkRevoked: true, allowBearer: true });
    if (!authed?.id) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized' },
        { status: 401, headers: cacheOff() }
      );
    }

    const uid = authed.id;
    const businessId = String(params.businessId || '').trim();
    if (!businessId) {
      return NextResponse.json(
        { success: false, message: 'Missing businessId' },
        { status: 400, headers: cacheOff() }
      );
    }

    const userFollowRef = adminDb
      .collection('users')
      .doc(uid)
      .collection('followingBusinesses')
      .doc(businessId);

    const bizFollowerRef = adminDb
      .collection('businesses')
      .doc(businessId)
      .collection('followers')
      .doc(uid);

    const batch = adminDb.batch();
    batch.delete(userFollowRef);
    batch.delete(bizFollowerRef);
    await batch.commit();

    return NextResponse.json({ success: true }, { status: 200, headers: cacheOff() });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[follow DELETE] error:', (err as any)?.message || err);
    return NextResponse.json(
      { success: false, message: 'Failed to unfollow.' },
      { status: 500, headers: cacheOff() }
    );
  }
}
