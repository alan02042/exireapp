// functions/src/businessApplications.trigger.ts
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import * as admin from 'firebase-admin';
import * as logger from 'firebase-functions/logger';

if (!admin.apps.length) admin.initializeApp();

const db = admin.firestore();
const auth = admin.auth();

/** Helpers ---------------------------------------------------------------- */

async function addRoleToUserDoc(uid: string, role: string) {
  const ref = db.collection('users').doc(uid);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const roles: string[] = snap.exists ? (snap.get('roles') ?? []) : [];
    if (!roles.includes(role)) {
      tx.set(
        ref,
        {
          roles: Array.from(new Set([...roles, role])),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    }
  });
}

async function removeRoleFromUserDoc(uid: string, role: string) {
  const ref = db.collection('users').doc(uid);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const roles: string[] = (snap.get('roles') ?? []) as string[];
    const next = roles.filter((r) => r !== role);
    tx.set(
      ref,
      {
        roles: next,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  });
}

/**
 * Merge custom claims without nuking unrelated ones.
 * To delete a key, pass `undefined`, `null`, or the string '__delete__'.
 */
async function patchCustomClaims(uid: string, patch: Record<string, unknown>) {
  const user = await auth.getUser(uid);
  const current = { ...(user.customClaims ?? {}) } as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined || value === null || value === '__delete__') delete current[key];
    else current[key] = value;
  }
  await auth.setCustomUserClaims(uid, current);
}

/** Signal the client to refresh ID token (you already watch this). */
async function bumpClaimsVersion(uid: string) {
  await db
    .collection('users')
    .doc(uid)
    .set(
      {
        claimsVersion: admin.firestore.FieldValue.increment(1),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
}

type Status = 'pending' | 'auto_approved' | 'approved' | 'denied' | 'rejected' | string;

function effectiveStatus(doc: any): Status {
  // Prefer new structure applicationDecision.status, fallback to legacy status
  const decisionStatus: Status | undefined = doc?.applicationDecision?.status;
  const legacyStatus: Status | undefined = doc?.status;
  return (decisionStatus ?? legacyStatus ?? 'pending') as Status;
}

function isApproved(status: Status): boolean {
  return status === 'approved' || status === 'auto_approved';
}

/** Trigger -----------------------------------------------------------------
 * Firestore trigger for application lifecycle changes.
 * Uses the canonical collection: /businessApplications/{uid}
 */
export const onBusinessApplicationWrite = onDocumentWritten(
  'businessApplications/{id}',
  async (event) => {
    const before = event.data?.before.exists ? (event.data!.before.data() as any) : null;
    const after = event.data?.after.exists ? (event.data!.after.data() as any) : null;
    if (!after) return;

    const appId = event.params.id;
    const uid: string | undefined = after.userId;
    if (!uid) {
      logger.warn('Application missing userId; skipping', { appId });
      return;
    }

    const prev = effectiveStatus(before);
    const next = effectiveStatus(after);

    const wasApproved = isApproved(prev);
    const nowApproved = isApproved(next);

    // No transition of interest → bail early
    if (wasApproved === nowApproved) {
      logger.debug('No approval-state change; skipping', { appId, prev, next });
      return;
    }

    try {
      if (!wasApproved && nowApproved) {
        // APPROVAL transition
        await Promise.all([
          addRoleToUserDoc(uid, 'business-admin'),
          patchCustomClaims(uid, { businessAdmin: true }),
          bumpClaimsVersion(uid),
          db.collection('auditLogs').add({
            type: 'businessAdminGranted',
            userId: uid,
            applicationId: appId,
            by: 'trigger',
            at: admin.firestore.FieldValue.serverTimestamp(),
          }),
        ]);
        logger.info('Granted business-admin', { uid, appId, status: next });
      } else if (wasApproved && !nowApproved) {
        // REVOCATION transition
        await Promise.all([
          removeRoleFromUserDoc(uid, 'business-admin'),
          patchCustomClaims(uid, { businessAdmin: '__delete__' }),
          bumpClaimsVersion(uid),
          db.collection('auditLogs').add({
            type: 'businessAdminRevoked',
            userId: uid,
            applicationId: appId,
            by: 'trigger',
            toStatus: next,
            at: admin.firestore.FieldValue.serverTimestamp(),
          }),
        ]);
        logger.info('Revoked business-admin', { uid, appId, status: next });
      }
    } catch (err) {
      logger.error('onBusinessApplicationWrite failed', {
        appId,
        uid,
        prev,
        next,
        error: (err as any)?.message || String(err),
      });
      throw err;
    }
  }
);
