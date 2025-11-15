// functions/src/onUserProfileWrite.ts
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import * as admin from 'firebase-admin';
import * as logger from 'firebase-functions/logger';

if (!admin.apps.length) admin.initializeApp();

const db = admin.firestore();
const auth = admin.auth();

/**
 * Patch custom claims without overwriting unrelated keys.
 * To delete a key, pass `undefined` | `null` | '__delete__'.
 */
async function patchCustomClaims(uid: string, patch: Record<string, unknown>) {
  const user = await auth.getUser(uid);
  const current = { ...(user.customClaims ?? {}) } as Record<string, unknown>;

  let mutated = false;
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || v === null || v === '__delete__') {
      if (k in current) {
        delete current[k];
        mutated = true;
      }
    } else if (current[k] !== v) {
      current[k] = v;
      mutated = true;
    }
  }

  if (!mutated) return false;
  await auth.setCustomUserClaims(uid, current);
  return true;
}

/** Signal the client to refresh ID token (your app already listens to this). */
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

/**
 * Sync selected custom-claims when /users/{uid} changes.
 * We only propagate non-conflicting booleans:
 *   - isBusiness
 *   - businessAdmin
 *   - businessVerified
 *
 * IMPORTANT:
 * - We do NOT set `role` here to avoid collisions with other systems that manage roles.
 *   If you want to derive role from these booleans, do it in ONE place only (e.g., your
 *   business application approval trigger), not here.
 */
export const syncClaimsOnUserProfileWrite = onDocumentWritten('users/{uid}', async (event) => {
  const uid = String(event.params.uid);

  const before = event.data?.before?.exists ? (event.data!.before!.data() as any) : null;
  const after = event.data?.after?.exists ? (event.data!.after!.data() as any) : null;

  // Deleted doc or no data → nothing to sync
  if (!after) {
    logger.debug('[claims] user doc deleted or missing; skipping', { uid });
    return;
  }

  // Extract booleans we’re willing to mirror into claims
  const fields = ['isBusiness', 'businessAdmin', 'businessVerified'] as const;

  // Build a patch only if values actually changed
  const patch: Record<string, unknown> = {};
  let hasDelta = false;

  for (const key of fields) {
    const prev = !!(before ? before[key] : undefined);
    const next = !!after[key];

    if (prev !== next) {
      patch[key] = next ? true : '__delete__';
      hasDelta = true;
    }
  }

  // If you must also mirror a string role from profile, do so carefully and consistently.
  // Example (commented out to avoid conflicts):
  // const prevRole = before?.role;
  // const nextRole = after?.role;
  // if (prevRole !== nextRole && typeof nextRole === 'string' && nextRole) {
  //   patch.role = nextRole;
  //   hasDelta = true;
  // }

  if (!hasDelta) {
    logger.debug('[claims] no relevant changes; skipping', { uid });
    return;
  }

  try {
    const updated = await patchCustomClaims(uid, patch);
    if (updated) {
      await bumpClaimsVersion(uid);
      logger.info('[claims] patched custom claims from user profile', { uid, patch });
    } else {
      logger.debug('[claims] patch produced no diff in custom claims', { uid, patch });
    }
  } catch (e) {
    logger.error('[claims] failed to patch custom claims', {
      uid,
      error: (e as any)?.message || String(e),
      patch,
    });
  }
});
