// src/app/api/business/verify/start/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

function cacheOff() {
  return { 'Cache-Control': 'no-store' as const, Vary: 'Authorization' as const };
}
const COLLECTION = 'business_applications'; // ✅ canonical

function bearer(req: NextRequest) {
  const m = (req.headers.get('authorization') || '').match(/^Bearer\s+(.+)$/i);
  return m?.[1]?.trim() || null;
}

export async function POST(req: NextRequest) {
  try {
    await ensureAdminReady();

    const { adminAuth, adminDb } = getFirebaseAdmin();

    const tok = bearer(req);
    if (!tok) {
      return NextResponse.json(
        { success: false, message: 'Missing Bearer token.' },
        { status: 401, headers: cacheOff() }
      );
    }

    const decoded = await adminAuth.verifyIdToken(tok, true);
    const uid = decoded.uid;

    // Load minimal profile info (best-effort)
    const userRef = adminDb.collection('users').doc(uid);
    const snap = await userRef.get();
    const u = (snap.exists ? snap.data() : {}) as Record<string, any>;

    // === Idempotency / Terminal-state short-circuit =========================
    const appRef = adminDb.collection(COLLECTION).doc(uid); // appId == uid
    const existingSnap = await appRef.get();
    const existing = existingSnap.exists ? (existingSnap.data() as any) : null;
    const existingStatus: string | undefined =
      existing?.status ?? existing?.applicationDecision?.status;

    // Already approved → short-circuit success
    if (existingStatus === 'approved' || existingStatus === 'auto_approved') {
      return NextResponse.json(
        {
          success: true,
          passed: true,
          score: existing?.score ?? 100,
          reasons: [],
          applicationId: uid,
          status: 'auto_approved',
          shouldRefreshToken: true,
        },
        { status: 200, headers: cacheOff() }
      );
    }

    // Rejected & locked by resubmitAfter → block until allowed
    const resubmitAfter: Timestamp | null =
      existing?.applicationDecision?.resubmitAfter ?? existing?.resubmitAfter ?? null;

    if (
      (existingStatus === 'denied' || existingStatus === 'rejected') &&
      resubmitAfter instanceof Timestamp &&
      resubmitAfter.toMillis() > Date.now()
    ) {
      return NextResponse.json(
        {
          success: false,
          message: `You can resubmit after ${resubmitAfter.toDate().toISOString()}.`,
        },
        { status: 403, headers: cacheOff() }
      );
    }

    // --- Heuristic scoring (soft gate, consistent with Wizard UX) ---
    let score = 0;
    const reasons: string[] = [];

    if ((decoded as any).email_verified) score += 25;
    else reasons.push('Verify your email.');

    if (typeof u.companyName === 'string' && u.companyName.trim().length >= 2) score += 15;
    else reasons.push('Add a company name in your profile.');

    if (u.avatarUrl || u.photoURL) score += 10;
    else reasons.push('Add a logo or profile image.');

    const socialLinks =
      u.socialLinks && typeof u.socialLinks === 'object'
        ? Object.values(u.socialLinks).filter(Boolean)
        : [];
    if (socialLinks.length > 0) score += 10;
    else reasons.push('Add at least one social link.');

    if (u.bio && String(u.bio).trim().length >= 10) score += 10;
    else reasons.push('Add a short business bio.');

    const threshold = 60;
    const passed = score >= threshold;

    const now = FieldValue.serverTimestamp();

    if (passed) {
      // Auto-approve (aligns with /api/business-applications/create)
      await appRef.set(
        {
          id: uid,
          userId: uid,
          applicantName: u.name ?? u.displayName ?? 'Applicant',
          businessName: u.companyName ?? 'Business',
          website: u.websiteUrl ?? null,
          email: decoded.email ?? null,
          phone: u.phone ?? null,
          socials: [],
          additionalNotes: null,
          riskLevel: 'low',
          status: 'auto_approved',
          reviewerId: 'system',
          reviewNotes: 'Auto-approved via quick verify',
          decisionSource: 'auto',
          createdAt: existing?.createdAt ?? now,
          approvedAt: now,
          updatedAt: now,
        },
        { merge: true }
      );

      // 👉 Claims/roles are granted by the Firestore trigger listening to approvals.

      // Notify + audit + bump claimsVersion (so client knows to refresh)
      await Promise.all([
        adminDb.collection('notifications').add({
          type: 'business_app_approved',
          recipientId: uid,
          applicationId: uid,
          title: 'You’re approved! 🎉',
          message: 'You can now post Explore events.',
          isRead: false,
          createdAt: now,
        }),
        adminDb.collection('auditLogs').add({
          type: 'businessAdminGranted',
          userId: uid,
          applicationId: uid,
          by: 'api:verify-start',
          at: now,
        }),
        userRef.set(
          {
            claimsVersion: FieldValue.increment(1),
            updatedAt: now,
          },
          { merge: true }
        ),
      ]);

      return NextResponse.json(
        {
          success: true,
          passed: true,
          score,
          reasons: [],
          applicationId: uid,
          status: 'auto_approved',
          shouldRefreshToken: true,
        },
        { status: 200, headers: cacheOff() }
      );
    }

    // Pending path — do not downgrade if already approved elsewhere
    if (existingStatus !== 'approved' && existingStatus !== 'auto_approved') {
      await appRef.set(
        {
          id: uid,
          userId: uid,
          applicantName: u.name ?? u.displayName ?? 'Applicant',
          businessName: u.companyName ?? 'Business',
          website: u.websiteUrl ?? null,
          email: decoded.email ?? null,
          phone: u.phone ?? null,
          socials: [],
          additionalNotes: null,
          riskLevel: existing?.riskLevel ?? 'medium',
          status: 'pending',
          reviewerId: null,
          reviewNotes: null,
          decisionSource: null,
          approvedAt: null,
          score,
          quickVerifyReasons: reasons,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        },
        { merge: true }
      );
    }

    return NextResponse.json(
      {
        success: true,
        passed: false,
        score,
        reasons,
        applicationId: uid,
        status: 'pending',
      },
      { status: 200, headers: cacheOff() }
    );
  } catch (e: any) {
    // eslint-disable-next-line no-console
    console.error('[/api/business/verify/start] error:', e);
    return NextResponse.json(
      { success: false, message: e?.message || 'Verification failed.' },
      { status: e?.message?.includes('Bearer') ? 401 : 500, headers: cacheOff() }
    );
  }
}
