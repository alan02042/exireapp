// src/app/api/business-applications/[appId]/review/route.ts
import { NextResponse, type NextRequest } from 'next/server';
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { sendEmail, tplApproved, tplRejected, tplNeedsInfo } from '@/services/email';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const noStore = { 'Cache-Control': 'no-store' as const, Vary: 'Authorization' as const };
const COLLECTION = 'business_applications';

type ReviewAction = 'approve' | 'reject' | 'request_info';

function isReviewer(decoded: any): boolean {
  // Support both array roles and legacy boolean flags
  const roles: string[] = Array.isArray(decoded?.roles) ? decoded.roles : [];
  return (
    roles.includes('admin') ||
    roles.includes('moderator') ||
    decoded?.admin === true ||
    decoded?.moderator === true
  );
}

export async function POST(req: NextRequest, { params }: { params: { appId: string } }) {
  try {
    await ensureAdminReady();

    // ✅ Lazy-init admin per-request
    const { adminAuth, adminDb } = getFirebaseAdmin();

    const id = params.appId?.trim();
    if (!id) {
      return NextResponse.json({ error: 'Missing appId' }, { status: 400, headers: noStore });
    }

    // 1) Auth (Bearer ID token from admin UI)
    const auth = req.headers.get('authorization') || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!token) {
      return NextResponse.json({ error: 'Missing Bearer token' }, { status: 401, headers: noStore });
    }

    const decoded = await adminAuth.verifyIdToken(token).catch(() => null);
    if (!decoded || !isReviewer(decoded)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: noStore });
    }

    // 2) Payload
    const body = await req.json().catch(() => ({}));
    const action: ReviewAction = (body?.action as ReviewAction) ?? 'reject';
    const reviewNotes = (body?.notes as string | undefined) ?? null;
    const requestedFields = (body?.requestedFields as string[] | undefined) ?? [];

    // 3) Load application (canonical path)
    const ref = adminDb.collection(COLLECTION).doc(id);
    const snap = await ref.get();
    if (!snap.exists) {
      return NextResponse.json({ error: 'Not found' }, { status: 404, headers: noStore });
    }

    const app = snap.data() as any;
    const status: string = app.status;

    // 3.1) Assert docId ↔ userId consistency (defense-in-depth)
    if (app.userId && app.userId !== id) {
      return NextResponse.json(
        { error: 'Application/user mismatch' },
        { status: 400, headers: noStore }
      );
    }

    // 3.2) Idempotent short-circuit for terminal states
    if (['approved', 'auto_approved', 'denied'].includes(status)) {
      return NextResponse.json({ success: true, status }, { status: 200, headers: noStore });
    }

    // 4) State guards for transitions from non-terminal states
    const allowFrom: Record<ReviewAction, string[]> = {
      approve: ['pending', 'needs_info'],
      reject: ['pending', 'needs_info'], // maps to final status 'denied'
      request_info: ['pending'],
    };
    if (!allowFrom[action].includes(status)) {
      return NextResponse.json(
        { error: `Cannot ${action} from status ${status}` },
        { status: 400, headers: noStore }
      );
    }

    // 5) Actions
    if (action === 'approve') {
      await Promise.all([
        ref.update({
          status: 'approved',
          reviewerId: decoded.uid,
          reviewNotes,
          decisionSource: 'manual',
          approvedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        }),
        // FYI: Claims/roles are granted by the Firestore trigger on approval
        adminDb.collection('auditLogs').add({
          type: 'businessApplicationApproved',
          userId: app.userId,
          applicationId: id,
          by: decoded.uid,
          at: FieldValue.serverTimestamp(),
        }),
        adminDb.collection('notifications').add({
          type: 'business_app_approved',
          recipientId: app.userId,
          applicationId: id,
          title: 'Application approved 🎉',
          message: 'You can now post Explore events.',
          isRead: false,
          createdAt: FieldValue.serverTimestamp(),
        }),
      ]);

      if (app?.email) {
        try {
          await sendEmail({
            to: app.email,
            subject: 'Your application is approved',
            html: tplApproved({ name: app.applicantName ?? 'there' }),
          });
        } catch {
          /* ignore mail failures */
        }
      }

      return NextResponse.json(
        { success: true, status: 'approved' },
        { status: 200, headers: noStore }
      );
    }

    if (action === 'request_info') {
      await Promise.all([
        ref.update({
          status: 'needs_info',
          reviewerId: decoded.uid,
          reviewNotes,
          requestedFields,
          updatedAt: FieldValue.serverTimestamp(),
        }),
        adminDb.collection('notifications').add({
          type: 'business_app_request_info',
          recipientId: app.userId,
          applicationId: id,
          title: 'More info needed',
          message: reviewNotes ?? 'Please provide the requested information.',
          requestedFields,
          isRead: false,
          createdAt: FieldValue.serverTimestamp(),
        }),
        adminDb.collection('auditLogs').add({
          type: 'businessAppRequestInfo',
          userId: app.userId,
          applicationId: id,
          by: decoded.uid,
          at: FieldValue.serverTimestamp(),
        }),
      ]);

      if (app?.email) {
        try {
          await sendEmail({
            to: app.email,
            subject: 'More info needed for your application',
            html: tplNeedsInfo({
              name: app.applicantName ?? 'there',
              fields: requestedFields,
              notes: reviewNotes ?? undefined,
            }),
          });
        } catch {
          /* ignore mail failures */
        }
      }

      return NextResponse.json(
        { success: true, status: 'needs_info' },
        { status: 200, headers: noStore }
      );
    }

    // reject → final status 'denied'
    await Promise.all([
      ref.update({
        status: 'denied',
        reviewerId: decoded.uid,
        reviewNotes,
        updatedAt: FieldValue.serverTimestamp(),
      }),
      adminDb.collection('auditLogs').add({
        type: 'businessAppRejected', // keep type name if other systems rely on it
        userId: app.userId,
        applicationId: id,
        by: decoded.uid,
        at: FieldValue.serverTimestamp(),
      }),
      adminDb.collection('notifications').add({
        type: 'business_app_rejected', // optional: rename to *_denied if desired
        recipientId: app.userId,
        applicationId: id,
        title: 'Application decision',
        message: reviewNotes ?? 'We’re unable to approve your application at this time.',
        isRead: false,
        createdAt: FieldValue.serverTimestamp(),
      }),
    ]);

    if (app?.email) {
      try {
        await sendEmail({
          to: app.email,
          subject: 'Your application decision',
          html: tplRejected({
            name: app.applicantName ?? 'there',
            notes: reviewNotes ?? undefined,
          }),
        });
      } catch {
        /* ignore mail failures */
      }
    }

    return NextResponse.json(
      { success: true, status: 'denied' },
      { status: 200, headers: noStore }
    );
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message ?? 'Internal error' },
      { status: 500, headers: noStore }
    );
  }
}
