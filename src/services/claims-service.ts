// src/services/claims-service.ts
"use server";

import { ensureAdminReady, adminDb } from "@/lib/firebase-admin";
import { getAuth } from "firebase-admin/auth";
import { FieldValue } from "firebase-admin/firestore";
import { USER_PROFILE_COLLECTION } from "@/lib/constants";

/** Shape we store inside custom claims (capabilities block) */
export type Capabilities = {
  canPostEvents?: boolean;
  canCreateSponsoredPosts?: boolean;
};

/* ----------------------------------------------------------------------------
 * Helpers
 * ------------------------------------------------------------------------- */

/** Resolve the canonical user doc id for a given auth UID. */
async function findUserDocIdForUid(uid: string): Promise<string | null> {
  // Fast path: /users/{uid}
  const direct = await adminDb.collection(USER_PROFILE_COLLECTION).doc(uid).get();
  if (direct.exists) return uid;

  // Canonical path: a doc whose 'uid' field matches
  const byUid = await adminDb
    .collection(USER_PROFILE_COLLECTION)
    .where("uid", "==", uid)
    .limit(1)
    .get();

  if (!byUid.empty) return byUid.docs[0].id;
  return null;
}

/** Shallow-merge capabilities onto existing claims.capabilities */
function mergeCapabilities(
  existingCustomClaims: Record<string, any> | undefined,
  patch: Capabilities
): Capabilities {
  return {
    ...(existingCustomClaims?.capabilities || {}),
    ...(patch || {}),
  };
}

/** Mirror select claim fields onto the *canonical* profile doc + bump claimsVersion. */
async function mirrorToProfile(
  uid: string,
  patch: Partial<{
    businessVerified: boolean;
    role: string | null | undefined;
    capabilities: Capabilities | undefined;
  }>
) {
  const now = FieldValue.serverTimestamp();
  const userId = (await findUserDocIdForUid(uid)) ?? uid;

  await adminDb.collection(USER_PROFILE_COLLECTION).doc(userId).set(
    {
      ...(patch.businessVerified !== undefined
        ? { businessVerified: patch.businessVerified }
        : {}),
      ...(patch.role !== undefined ? { role: patch.role } : {}),
      ...(patch.capabilities !== undefined ? { capabilities: patch.capabilities } : {}),
      claimsVersion: FieldValue.increment(1),
      lastClaimsUpdatedAt: now,
      updatedAt: now,
    },
    { merge: true }
  );
}

/** Get and merge existing custom claims safely. */
async function mergeCustomClaims(uid: string, patch: Record<string, any>) {
  const auth = getAuth();
  const user = await auth.getUser(uid);
  const current = (user.customClaims || {}) as Record<string, any>;
  await auth.setCustomUserClaims(uid, { ...current, ...patch });
}

/* ----------------------------------------------------------------------------
 * Public API
 * ------------------------------------------------------------------------- */

/**
 * Set / unset the businessVerified flag in custom claims.
 * Also mirrors to the user profile and bumps claimsVersion for clients to refresh.
 */
export async function setBusinessVerified(
  uid: string,
  value: boolean
): Promise<{ success: true } | { success: false; message: string }> {
  try {
    await ensureAdminReady();
    if (!uid) return { success: false, message: "Missing uid" };

    await mergeCustomClaims(uid, { businessVerified: !!value });
    await mirrorToProfile(uid, { businessVerified: !!value });

    return { success: true };
  } catch (e: any) {
    console.error("[claims-service] setBusinessVerified error", e?.stack || e);
    return { success: false, message: "Failed to set businessVerified" };
  }
}

/**
 * Set capability flags in custom claims.
 * Example: setCapabilities(uid, { canCreateSponsoredPosts: true })
 *
 * NOTE: This **merges** with any existing capabilities; it won’t remove others.
 */
export async function setCapabilities(
  uid: string,
  patch: Capabilities
): Promise<{ success: true } | { success: false; message: string }> {
  try {
    await ensureAdminReady();
    if (!uid) return { success: false, message: "Missing uid" };

    const auth = getAuth();
    const user = await auth.getUser(uid);
    const current = (user.customClaims || {}) as Record<string, any>;
    const nextCaps = mergeCapabilities(current, patch);

    await auth.setCustomUserClaims(uid, {
      ...current,
      capabilities: nextCaps,
    });

    await mirrorToProfile(uid, { capabilities: nextCaps });

    return { success: true };
  } catch (e: any) {
    console.error("[claims-service] setCapabilities error", e?.stack || e);
    return { success: false, message: "Failed to set capabilities" };
  }
}

/**
 * Force clients to refresh their ID token & re-fetch claims.
 * - Revokes refresh tokens (Auth) so next token fetch pulls the new claims.
 * - Bumps claimsVersion on the profile so the UI knows to refresh proactively.
 */
export async function refreshClaimsForUid(
  uid: string
): Promise<{ success: true } | { success: false; message: string }> {
  try {
    await ensureAdminReady();
    if (!uid) return { success: false, message: "Missing uid" };

    const auth = getAuth();
    await auth.revokeRefreshTokens(uid);

    // Mirror-only bump to notify clients observing profile changes
    await mirrorToProfile(uid, {});

    return { success: true };
  } catch (e: any) {
    console.error("[claims-service] refreshClaimsForUid error", e?.stack || e);
    return { success: false, message: "Failed to refresh claims" };
  }
}
