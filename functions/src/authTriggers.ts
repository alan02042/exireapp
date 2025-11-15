// functions/src/authTriggers.ts
import * as functions from 'firebase-functions/v1'; // v1 for auth trigger
import * as admin from 'firebase-admin';
import * as logger from 'firebase-functions/logger';

if (admin.apps.length === 0) {
  admin.initializeApp();
}

const USERS = 'users';

/**
 * Auth trigger — runs whenever a new Firebase Auth user is created.
 */
export const createUserProfile = functions
  .region('us-central1') // adjust to your project region if needed
  .auth.user()
  .onCreate(async (user) => {
    const db = admin.firestore();
    const now = admin.firestore.FieldValue.serverTimestamp();

    const id = user.uid;
    const userRef = db.collection(USERS).doc(id);

    try {
      const snap = await userRef.get();
      if (snap.exists) {
        logger.debug('[auth.onCreate] profile already exists; skipping', { uid: id });
        return;
      }
    } catch (err) {
      logger.error('[auth.onCreate] failed to read user profile', {
        uid: id,
        error: (err as any)?.message || String(err),
      });
      // still attempt to proceed; if read failed due to transient issue, write may still succeed
    }

    // Normalize + fallbacks
    const email = (user.email ?? '').toLowerCase();
    const derivedName =
      user.displayName ||
      (email ? email.split('@')[0] : '') ||
      'New user';

    const baseProfile = {
      id,
      uid: id, // legacy alias if your client still reads it
      handle: null as string | null, // keep null to clearly represent "unset"
      name: derivedName,
      email,

      // images
      avatarUrl: user.photoURL ?? null,
      photoURL: user.photoURL ?? null, // legacy alias

      // profile content
      bio: null as string | null,
      interests: [] as string[],

      // location
      location: null as string | null,
      city: null as string | null,
      state: null as string | null,
      country: null as string | null,

      // prefs / completeness
      dateOfBirth: null as string | null,
      pinnedWallSlugs: [] as string[],
      followedWallSlugs: [] as string[],

      // social graph
      blockedUserIds: [] as string[],
      friendIds: [] as string[],
      outgoingFriendRequests: [] as string[],
      incomingFriendRequests: [] as string[],
      joinedGroupIds: [] as string[],

      // social links
      socialLinks: {
        instagram: null as string | null,
        facebook: null as string | null,
        x: null as string | null,
        linkedin: null as string | null,
      },

      // timestamps
      createdAt: now,
      updatedAt: now,
    };

    const batch = db.batch();
    batch.set(userRef, baseProfile, { merge: false });

    try {
      await batch.commit();
      logger.info('[auth.onCreate] seeded user profile + welcome notification', { uid: id });
    } catch (err) {
      logger.error('[auth.onCreate] failed to seed user profile', {
        uid: id,
        error: (err as any)?.message || String(err),
      });
      throw err;
    }
  });
