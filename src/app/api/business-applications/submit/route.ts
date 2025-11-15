// src/app/api/business-applications/submit/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { z } from 'zod';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

function cacheOff() {
  return { 'Cache-Control': 'no-store' as const, Vary: 'Cookie, Authorization' as const };
}

const socialTypeEnum = z.enum([
  'google',
  'facebook',
  'instagram',
  'linkedin',
  'tiktok',
  'youtube',
  'x',
]);
const socialLink = z.object({ type: socialTypeEnum, url: z.string().url().max(500) });

const payloadSchema = z.object({
  legalName: z.string().min(2).max(120),
  websiteUrl: z.string().url().max(500).nullable().optional(),
  contactEmail: z.string().email().max(200),
  contactPhone: z.string().max(40).nullable().optional(),
  address: z.string().max(200).nullable().optional(),
  city: z.string().max(100).nullable().optional(),
  state: z.string().max(100).nullable().optional(),
  description: z.string().max(1000).nullable().optional(),
  socials: z.array(socialLink).max(7).optional(),
  helpIntent: z.enum(['promote_now', 'promote_future']),
});

function bearer(req: NextRequest) {
  const a = req.headers.get('authorization') || '';
  return a.startsWith('Bearer ') ? a.slice(7) : null;
}

function cookieCandidates(): string[] {
  const explicit = process.env.SESSION_COOKIE_NAME?.trim();
  return explicit
    ? [explicit, '__Host-session', 'session', '__session']
    : ['__Host-session', 'session', '__session'];
}

function httpsify(u?: string | null): string | null {
  if (!u) return null;
  const s = u.trim();
  if (!s) return null;
  return s.startsWith('http://') || s.startsWith('https://') ? s : `https://${s}`;
}

type Api<T> = { success: true; data: T } | { success: false; message: string };

export async function POST(req: NextRequest) {
  try {
    await ensureAdminReady();

    // ✅ Lazy-init admin (no top-level adminAuth/adminDb)
    const { adminAuth, adminDb } = getFirebaseAdmin();

    // Accept session cookie (revocation-aware) OR Bearer ID token
    let decoded: any = null;

    for (const name of cookieCandidates()) {
      const v = req.cookies.get(name)?.value;
      if (!v) continue;
      try {
        decoded = await adminAuth.verifySessionCookie(v, true);
        break;
      } catch {
        /* keep trying */
      }
    }

    if (!decoded) {
      const tokenStr = bearer(req);
      if (tokenStr) {
        decoded = await adminAuth.verifyIdToken(tokenStr, true).catch(() => null);
      }
    }

    if (!decoded?.uid) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Unauthorized' },
        { status: 401, headers: cacheOff() }
      );
    }
    const uid: string = decoded.uid;

    const body = await req.json().catch(() => null);
    const parsed = payloadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json<Api<never>>(
        {
          success: false,
          message: parsed.error.issues
            .map((i) => `${i.path.join('.')}: ${i.message}`)
            .join('; '),
        },
        { status: 400, headers: cacheOff() }
      );
    }
    const input = parsed.data;

    const now = FieldValue.serverTimestamp();
    const docRef = adminDb.collection('business_applications').doc(uid); // canonical collection name

    // Fetch existing application to enforce resubmission window and preserve approvals
    const snap = await docRef.get();
    const existing = snap.exists ? (snap.data() as any) : null;

    const existingDecision = existing?.applicationDecision ?? null;
    const existingStatus: string | undefined = existingDecision?.status ?? existing?.status;

    // If denied/rejected and resubmitAfter is set in the future → block
    const resubmitAfter: Timestamp | null =
      existingDecision?.resubmitAfter ?? existing?.resubmitAfter ?? null;

    if (
      (existingStatus === 'denied' || existingStatus === 'rejected') &&
      resubmitAfter instanceof Timestamp &&
      resubmitAfter.toMillis() > Date.now()
    ) {
      const when = resubmitAfter.toDate().toISOString();
      return NextResponse.json<Api<never>>(
        { success: false, message: `You can resubmit after ${when}.` },
        { status: 403, headers: cacheOff() }
      );
    }

    // Determine status: keep approved/auto_approved as-is; else set to pending
    const lockedApproved =
      existingStatus === 'approved' || existingStatus === 'auto_approved';
    const nextStatus = lockedApproved ? existingStatus : 'pending';

    // Normalize + dedupe socials by type
    const uniqueByType = new Map<string, string>();
    for (const s of input.socials ?? []) {
      const url = httpsify(s.url);
      if (url) uniqueByType.set(s.type, url);
    }
    const socials = Array.from(uniqueByType.entries()).map(([type, url]) => ({ type, url }));

    // Prepare write
    const update: any = {
      id: uid,
      userId: uid,
      applicantName: decoded.name ?? decoded.email ?? null,
      businessName: input.legalName,
      website: httpsify(input.websiteUrl) ?? null,
      email: input.contactEmail,
      phone: input.contactPhone ?? null,
      address: input.address ?? null,
      city: input.city ?? null,
      state: input.state ?? null,
      socials,
      additionalNotes: input.description ?? null,
      helpIntent: input.helpIntent,
      riskLevel: existing?.riskLevel ?? 'medium',
      status: nextStatus,
      updatedAt: now,
      createdAt: existing?.createdAt ?? now,
    };

    // If we’re moving back to pending, clear decision fields so reviewers don’t see stale info
    if (!lockedApproved) {
      update.applicationDecision = {
        status: 'pending',
        reason: null,
        decidedAt: null,
      };
      update.resubmitAfter = null;
      update.reviewerId = null;
      update.reviewNotes = null;
    }

    await docRef.set(update, { merge: true });

    return NextResponse.json<Api<{ id: string; status: string }>>(
      { success: true, data: { id: uid, status: nextStatus! } },
      { status: 200, headers: cacheOff() }
    );
  } catch (err: any) {
    // eslint-disable-next-line no-console
    console.error('[business-applications.submit] error', err);
    return NextResponse.json<Api<never>>(
      { success: false, message: 'Internal error.' },
      { status: 500, headers: cacheOff() }
    );
  }
}
