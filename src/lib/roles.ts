// src/lib/roles.ts
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { USER_PROFILE_COLLECTION } from '@/lib/constants';

type ClaimsPatch = Record<string, unknown>;

/** Find the canonical user doc id for a given auth UID (userId-first). */
async function findUserDocIdForUid(uid: string): Promise<string | null> {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  // Fast path: /users/{uid}
  const direct = await adminDb.collection(USER_PROFILE_COLLECTION).doc(uid).get();
  if (direct.exists) return uid;

  // Canonical path: a doc whose 'uid' field matches
  const byUid = await adminDb
    .collection(USER_PROFILE_COLLECTION)
    .where('uid', '==', uid)
    .limit(1)
    .get();

  if (!byUid.empty) return byUid.docs[0].id;
  return null;
}

/** Bump a monotonic claimsVersion on the user profile doc (signals clients). */
async function bumpProfileClaimsVersion(uid: string) {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  const userId = (await findUserDocIdForUid(uid)) ?? uid;
  await adminDb
    .collection(USER_PROFILE_COLLECTION)
    .doc(userId)
    .set(
      {
        claimsVersion: FieldValue.increment(1),
        updatedAt: FieldValue.serverTimestamp(),
        lastClaimsUpdatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
}

/**
 * Merge custom claims and bump a numeric claimsVersion so the client knows to refresh.
 * Also keeps a timestamp for debugging (claimsUpdatedAt).
 */
export async function upsertCustomClaims(uid: string, patch: ClaimsPatch) {
  await ensureAdminReady();
  const { adminAuth } = getFirebaseAdmin();

  const user = await adminAuth.getUser(uid);
  const current = (user.customClaims ?? {}) as ClaimsPatch;
  const nextVersion = (Number((current as any)?.claimsVersion) || 0) + 1;

  await adminAuth.setCustomUserClaims(uid, {
    ...current,
    ...patch,
    claimsVersion: nextVersion,
    claimsUpdatedAt: Date.now(),
  });

  // Mirror the bump in Firestore so the app can detect version drift via onSnapshot
  await bumpProfileClaimsVersion(uid);
}

/** Add a role string to the user's Firestore doc roles[]. */
export async function addRoleToUserDoc(uid: string, role: string) {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  const userId = (await findUserDocIdForUid(uid)) ?? uid;
  const ref = adminDb.collection(USER_PROFILE_COLLECTION).doc(userId);

  await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const roles: string[] = (snap.exists ? (snap.get('roles') ?? []) : []) as string[];
    if (!roles.includes(role)) {
      const next = Array.from(new Set([...roles, role]));
      tx.set(
        ref,
        { roles: next, updatedAt: FieldValue.serverTimestamp() },
        { merge: true },
      );
    }
  });
}

/** Optional helper: patch capabilities on custom claims. */
async function upsertCapabilities(
  uid: string,
  caps: Partial<{ canPostEvents: boolean; canCreateSponsoredPosts: boolean }>,
) {
  await ensureAdminReady();
  const { adminAuth } = getFirebaseAdmin();

  const user = await adminAuth.getUser(uid);
  const curr = (user.customClaims ?? {}) as any;
  const mergedCaps = {
    ...(typeof curr.capabilities === 'object' ? curr.capabilities : {}),
    ...caps,
  };
  await upsertCustomClaims(uid, { capabilities: mergedCaps });
}

/**
 * Grants the ability to post Explore events.
 * - Adds 'business-admin' to user doc roles[]
 * - Sets custom claims: { businessAdmin: true, capabilities.canPostEvents = true }
 * - (Optional) writes an audit log entry when `auditBy` provided
 */
export async function grantBusinessAdmin(uid: string, auditBy?: string) {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  await addRoleToUserDoc(uid, 'business-admin');

  await Promise.all([
    upsertCapabilities(uid, { canPostEvents: true }),
    upsertCustomClaims(uid, { businessAdmin: true }),
    auditBy
      ? adminDb.collection('auditLogs').add({
          type: 'grantBusinessAdmin',
          userId: uid,
          by: auditBy,
          at: FieldValue.serverTimestamp(),
        })
      : Promise.resolve(),
  ]);
}

/**
 * Revokes the ability to post Explore events.
 * - Removes 'business-admin' from roles[]
 * - Removes `businessAdmin` flag from custom claims (keeps other claims)
 * - Leaves capabilities alone unless you explicitly want to disable posting here.
 */
export async function revokeBusinessAdmin(uid: string, auditBy?: string) {
  await ensureAdminReady();
  const { adminDb, adminAuth } = getFirebaseAdmin();

  const userId = (await findUserDocIdForUid(uid)) ?? uid;
  const ref = adminDb.collection(USER_PROFILE_COLLECTION).doc(userId);

  await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const roles: string[] = (snap.exists ? (snap.get('roles') ?? []) : []) as string[];
    const next = roles.filter((r) => r !== 'business-admin');
    tx.set(ref, { roles: next, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  });

  // Remove only businessAdmin; keep the rest intact
  const user = await adminAuth.getUser(uid);
  const current = (user.customClaims ?? {}) as any;
  const { businessAdmin: _drop, claimsUpdatedAt: _oldTs, claimsVersion: oldVer, ...rest } =
    current;

  // Bump version on removal
  await adminAuth.setCustomUserClaims(uid, {
    ...rest,
    claimsVersion: (Number(oldVer) || 0) + 1,
    claimsUpdatedAt: Date.now(),
  });
  await bumpProfileClaimsVersion(uid);

  if (auditBy) {
    await adminDb.collection('auditLogs').add({
      type: 'revokeBusinessAdmin',
      userId: uid,
      by: auditBy,
      at: FieldValue.serverTimestamp(),
    });
  }
}

/**
 * Optional: let this user create sponsored Explore posts.
 * (Kept separate from grantBusinessAdmin so you can control it per-user.)
 */
export async function grantSponsoredPosting(uid: string, auditBy?: string) {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  await Promise.all([
    upsertCapabilities(uid, { canCreateSponsoredPosts: true }),
    auditBy
      ? adminDb.collection('auditLogs').add({
          type: 'grantSponsoredPosting',
          userId: uid,
          by: auditBy,
          at: FieldValue.serverTimestamp(),
        })
      : Promise.resolve(),
  ]);
}

/** Optional: revoke sponsored Explore posting. */
export async function revokeSponsoredPosting(uid: string, auditBy?: string) {
  await ensureAdminReady();
  const { adminAuth, adminDb } = getFirebaseAdmin();

  const user = await adminAuth.getUser(uid);
  const curr = (user.customClaims ?? {}) as any;
  const nextCaps = { ...(curr.capabilities || {}) };
  delete nextCaps.canCreateSponsoredPosts;

  await upsertCustomClaims(uid, { capabilities: nextCaps });

  if (auditBy) {
    await adminDb.collection('auditLogs').add({
      type: 'revokeSponsoredPosting',
      userId: uid,
      by: auditBy,
      at: FieldValue.serverTimestamp(),
    });
  }
}

/**
 * Adds a user as an admin on a business.
 * - Writes /businesses/{businessId}/admins/{uid}
 * - Mirrors businessIds[] on user doc for quick lookups
 * - Grants businessAdmin role/capability
 */
export async function addBusinessAdmin(
  businessId: string,
  uid: string,
  role: 'owner' | 'admin' = 'admin',
) {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  const adminRef = adminDb
    .collection('businesses')
    .doc(businessId)
    .collection('admins')
    .doc(uid);

  await adminRef.set({ role, addedAt: FieldValue.serverTimestamp() }, { merge: true });

  const userId = (await findUserDocIdForUid(uid)) ?? uid;
  const userRef = adminDb.collection(USER_PROFILE_COLLECTION).doc(userId);

  await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(userRef);
    const ids: string[] = (snap.exists ? (snap.get('businessIds') ?? []) : []) as string[];
    const next = Array.from(new Set([...ids, businessId]));
    tx.set(
      userRef,
      { businessIds: next, updatedAt: FieldValue.serverTimestamp() },
      { merge: true },
    );
  });

  await grantBusinessAdmin(uid);
}

/**
 * Removes a user as an admin on a business.
 * - Deletes /businesses/{businessId}/admins/{uid}
 * - Mirrors from businessIds[] on user doc
 * - Does NOT auto-revoke global businessAdmin/custom claims in case the user
 *   still admins other businesses. Handle strict per-business gating at the API layer.
 */
export async function removeBusinessAdmin(businessId: string, uid: string) {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  const adminRef = adminDb
    .collection('businesses')
    .doc(businessId)
    .collection('admins')
    .doc(uid);
  await adminRef.delete();

  const userId = (await findUserDocIdForUid(uid)) ?? uid;
  const userRef = adminDb.collection(USER_PROFILE_COLLECTION).doc(userId);

  await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(userRef);
    const ids: string[] = (snap.exists ? (snap.get('businessIds') ?? []) : []) as string[];
    const next = ids.filter((id) => id !== businessId);
    tx.set(
      userRef,
      { businessIds: next, updatedAt: FieldValue.serverTimestamp() },
      { merge: true },
    );
  });

  // Intentionally do not touch custom claims here (see note above).
}
