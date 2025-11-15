// functions/src/onBusinessApplicationApproved.ts
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import * as admin from 'firebase-admin';
import * as logger from 'firebase-functions/logger';

if (!admin.apps.length) admin.initializeApp();

const db = admin.firestore();

type BusinessApplication = {
  userId: string;
  status?: 'pending' | 'approved' | 'auto_approved' | 'denied' | 'rejected' | 'needs_info';
  applicationDecision?: { status?: string | null };
  businessId?: string; // optional override; default to appId/uid
  applicantName?: string | null;
  businessName?: string | null;
  website?: string | null;
  email?: string | null;
  phone?: string | null;
  socials?: Array<{ type: string; url: string }>;
  additionalNotes?: string | null;
  approvedBy?: string | null;
  approvedAt?: FirebaseFirestore.Timestamp | null;
};

/** Resolve effective status with backward-compat (prefers applicationDecision.status). */
function effectiveStatus(doc: BusinessApplication | null | undefined): string {
  if (!doc) return 'pending';
  return doc.applicationDecision?.status ?? doc.status ?? 'pending';
}

function isApproved(status: string): boolean {
  return status === 'approved' || status === 'auto_approved';
}

/** Create / upsert the canonical /businesses/{businessId} profile on first approval. */
async function ensureBusinessProfile(businessId: string, app: BusinessApplication) {
  const ref = db.collection('businesses').doc(businessId);
  const snap = await ref.get();
  const now = admin.firestore.FieldValue.serverTimestamp();

  if (snap.exists) {
    await ref.set(
      {
        id: businessId,
        name: app.businessName ?? (snap.get('name') as string) ?? 'Business',
        website: app.website ?? (snap.get('website') as string | null) ?? null,
        email: app.email ?? (snap.get('email') as string | null) ?? null,
        phone: app.phone ?? (snap.get('phone') as string | null) ?? null,
        socials: app.socials ?? (snap.get('socials') as Array<{ type: string; url: string }>) ?? [],
        ownerId: app.userId,
        updatedAt: now,
      },
      { merge: true }
    );
  } else {
    await ref.set({
      id: businessId,
      name: app.businessName ?? 'Business',
      website: app.website ?? null,
      email: app.email ?? null,
      phone: app.phone ?? null,
      socials: app.socials ?? [],
      ownerId: app.userId,
      createdAt: now,
      updatedAt: now,
      // Optional future fields:
      avatarUrl: null,
      handle: null,
      city: null,
      state: null,
    });
  }
}

/** Ensure the applicant is listed as an admin of the business. */
async function ensureBusinessAdmin(businessId: string, uid: string) {
  const now = admin.firestore.FieldValue.serverTimestamp();
  const adminRef = db.collection('businesses').doc(businessId).collection('admins').doc(uid);
  await adminRef.set(
    {
      role: 'owner',
      addedAt: now,
      updatedAt: now,
    },
    { merge: true }
  );
}

/** Set/merge custom claims so the user can post Explore events immediately. */
async function ensureClaimsForApprovedBusiness(uid: string) {
  const auth = admin.auth();
  const user = await auth.getUser(uid);
  const existing = (user.customClaims as Record<string, any>) || {};

  // Merge existing capabilities with canPostEvents: true
  const mergedCapabilities = {
    ...(existing.capabilities || {}),
    canPostEvents: true,
  };

  const newClaims = {
    ...existing,
    businessVerified: true,
    businessAdmin: true, // adjust if you only want owner to have admin
    capabilities: mergedCapabilities,
  };

  await auth.setCustomUserClaims(uid, newClaims);
  return newClaims;
}

/** Mirror claims to /users/{uid} for UI convenience (non-authoritative). */
async function mirrorClaimsToUserDoc(uid: string, claims: Record<string, any>) {
  const now = admin.firestore.FieldValue.serverTimestamp();
  await db.doc(`users/${uid}`).set(
    {
      businessVerified: !!claims.businessVerified,
      businessAdmin: !!claims.businessAdmin,
      capabilities: claims.capabilities || {},
      claimsVersion: (Date.now()), // helps clients decide to refresh
      updatedAt: now,
    },
    { merge: true }
  );
}

/**
 * Trigger: on write to /businessApplications/{appId}
 * - Acts ONLY on transition into an approved state.
 * - Handles business profile provisioning, admin roster, notifications, audit logging,
 *   and now ALSO sets custom claims (including capabilities.canPostEvents = true).
 */
export const onBusinessApplicationApproved = onDocumentWritten(
  'businessApplications/{appId}',
  async (event) => {
    const before = event.data?.before?.exists ? (event.data!.before!.data() as BusinessApplication) : null;
    const after  = event.data?.after?.exists  ? (event.data!.after!.data()  as BusinessApplication) : null;
    if (!after) return;

    const appId = event.params.appId;
    const uid = after.userId;
    if (!uid) {
      logger.warn('[onBusinessApplicationApproved] Missing userId', { appId });
      return;
    }

    const prev = effectiveStatus(before);
    const next = effectiveStatus(after);
    const wasApproved = isApproved(prev);
    const nowApproved = isApproved(next);

    // Only act on FIRST transition into an approved state.
    if (wasApproved || !nowApproved) {
      logger.debug('[onBusinessApplicationApproved] no-op (no new approval)', { appId, prev, next });
      return;
    }

    const businessId = after.businessId || appId;
    const nowTs = admin.firestore.FieldValue.serverTimestamp();

    try {
      // 1) Ensure business profile
      await ensureBusinessProfile(businessId, after);

      // 2) Ensure business admin roster includes the applicant (API relies on this)
      await ensureBusinessAdmin(businessId, uid);

      // 3) Set/merge custom claims so the user can post events immediately
      const claims = await ensureClaimsForApprovedBusiness(uid);

      // 4) Mirror claims to /users/{uid} to help client UI
      await mirrorClaimsToUserDoc(uid, claims);

      // 5) Notification + audit
      await Promise.all([
        db.collection('notifications').add({
          type: 'business_app_approved',
          recipientId: uid,
          actorId: 'system',
          title: 'You’re approved! 🎉',
          message: 'You can now post Explore events.',
          isRead: false,
          createdAt: nowTs,
        }),
        db.collection('auditLogs').add({
          type: 'businessApplicationApproved',
          userId: uid,
          applicationId: appId,
          businessId,
          by: after.approvedBy ?? 'system',
          at: nowTs,
        }),
      ]);

      logger.info('[onBusinessApplicationApproved] Completed provisioning + claims', {
        appId,
        businessId,
        uid,
        status: next,
      });
    } catch (err) {
      logger.error('[onBusinessApplicationApproved] failed', {
        appId,
        uid,
        error: (err as any)?.message || String(err),
      });
      throw err;
    }
  }
);
