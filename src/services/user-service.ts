// src/services/user-service.ts
'use server';

import { getFirebaseAdmin, ensureAdminReady } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { revalidatePath } from 'next/cache';
import type { UserProfile, SocialLinks } from '@/types/user';
import { validateUserProfileUpdates } from '@/lib/validators/user-profile-validator';
import { USER_PROFILE_COLLECTION } from '@/lib/constants';
import { HANDLE_REGEX } from '@/lib/handle';

/* ------------------------------------------------------------------ *
 *                         Small utils
 * ------------------------------------------------------------------ */

function pruneUndefined<T extends Record<string, any>>(obj: T): T {
  const out: any = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function toInt(x: unknown, fallback = 0): number {
  const n = typeof x === 'string' ? Number(x) : (x as number);
  return Number.isFinite(n) ? (n as number) : fallback;
}

/* ------------------------------------------------------------------ *
 *                         userId / uid helpers
 * ------------------------------------------------------------------ */

export async function getUserIdByUid(uid: string): Promise<string | null> {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();
  if (!uid) return null;

  // Fast path: doc id equals uid?
  const directRef = adminDb.collection(USER_PROFILE_COLLECTION).doc(uid);
  const directSnap = await directRef.get();
  if (directSnap.exists) return uid;

  // Fallback: legacy shape where `uid` is a field
  const q = await adminDb
    .collection(USER_PROFILE_COLLECTION)
    .where('uid', '==', uid)
    .limit(1)
    .get();
  if (q.empty) return null;
  return q.docs[0].id; // canonical userId (doc id)
}

/* ------------------------------------------------------------------ *
 *                         Handle helpers
 * ------------------------------------------------------------------ */

function normalizeHandle(h: string): string {
  return String(h || '').trim().replace(/^@+/, '').toLowerCase();
}
function handleDocId(h: string): string {
  return normalizeHandle(h);
}
const HANDLES_COLLECTION = 'handles';

// Server-side base handle builder (keeps a-z, 0-9, underscores)
function toHandleBaseFromName(s: string): string {
  const base = String(s || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // strip diacritics
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')     // non-alnum -> underscore
    .replace(/^_+|_+$/g, '')         // trim underscores
    .slice(0, 24);                   // soft limit for base
  return base || 'user';
}
function toHandleBaseFromFirstLast(first?: string | null, last?: string | null): string {
  const f = toHandleBaseFromName(first || '');
  const l = toHandleBaseFromName(last || '');
  const joined = l ? `${f}_${l}` : f;
  return joined.replace(/_+/g, '_').replace(/^_+|_+$/g, '');
}

/* ------------------------------------------------------------------ *
 *                 Local helper: friend/social notifications
 * ------------------------------------------------------------------ */

type SocialNotificationType = 'friend_request' | 'friend_request_accepted';

async function enqueueSocialNotification(args: {
  recipientId: string;
  actorId: string;
  type: SocialNotificationType;
  title: string;
  body?: string;
}) {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  const { recipientId, actorId } = args;
  if (!recipientId || !actorId || recipientId === actorId) return; // no self-notify

  const trimmedTitle = String(args.title ?? '').trim().slice(0, 120);
  const trimmedBody =
    typeof args.body === 'string' ? args.body.trim().slice(0, 500) : undefined;

  await adminDb.collection('notifications').add({
    recipientId,
    actorId,
    type: args.type,
    title: trimmedTitle,
    ...(trimmedBody ? { body: trimmedBody } : {}),
    isRead: false,
    createdAt: FieldValue.serverTimestamp(),
  });
}

/* ------------------------------------------------------------------ *
 *                           Serialization
 * ------------------------------------------------------------------ */

// Safe serializer for admin SDK types
function serializeData(v: any): any {
  if (v === null || typeof v !== 'object') return v;

  // Firestore Timestamp (admin): has toDate()
  if (typeof (v as any).toDate === 'function') {
    try { return (v as any).toDate().toISOString(); } catch { /* ignore */ }
  }

  // DocumentReference (admin): .path and .id
  if (typeof (v as any).path === 'string' && typeof (v as any).id === 'string') {
    return { __ref: (v as any).path, id: (v as any).id };
  }

  // GeoPoint
  if (typeof (v as any).latitude === 'number' && typeof (v as any).longitude === 'number') {
    return { __geo: { lat: (v as any).latitude, lng: (v as any).longitude } };
  }

  // Bytes
  if (typeof (v as any).toBase64 === 'function') {
    try { return { __bytes: (v as any).toBase64() }; } catch { return '__bytes'; }
  }

  if (Array.isArray(v)) return v.map(serializeData);

  const out: Record<string, any> = {};
  for (const k in v) {
    try { out[k] = serializeData(v[k]); }
    catch { out[k] = `__error_serializing_field__:${k}`; }
  }
  return out;
}

/** Ensure doc conforms to `UserProfile` shape (including business + stats fields). */
function hydrateProfile(id: string, raw: any): UserProfile {
  const data = serializeData(raw ?? {});
  const links: SocialLinks = {
    instagram: data?.socialLinks?.instagram ?? null,
    facebook:  data?.socialLinks?.facebook  ?? null,
    x:         data?.socialLinks?.x         ?? null,
    linkedin:  data?.socialLinks?.linkedin  ?? null,
    youtube:   data?.socialLinks?.youtube   ?? null,
    tiktok:    data?.socialLinks?.tiktok    ?? null,
  };

  const profile: UserProfile & { claimsVersion?: number } = {
    id,
    uid: data.uid ?? id,
    handle: data.handle ?? '',
    name: data.name ?? '',
    email: data.email ?? '',
    role: (data.role ?? 'user') as any,
    businessVerified: !!data.businessVerified,

    isBusiness: !!data.isBusiness,
    firstName: data.firstName ?? null,
    lastName: data.lastName ?? null,
    companyName: data.companyName ?? null,

    avatarUrl: data.avatarUrl ?? null,
    photoURL:  data.photoURL  ?? null,

    bio: data.bio ?? null,
    interests: Array.isArray(data.interests) ? data.interests : [],

    location: data.location ?? null,
    city:     data.city     ?? null,
    state:    data.state    ?? null,
    country:  data.country  ?? null,

    dateOfBirth: data.dateOfBirth ?? null,

    pinnedWallSlugs: Array.isArray(data.pinnedWallSlugs)
      ? data.pinnedWallSlugs
      : Array.isArray(data.pinnedWalls) ? data.pinnedWalls : [],
    followedWallSlugs: Array.isArray(data.followedWallSlugs)
      ? data.followedWallSlugs
      : Array.isArray(data.followedWalls) ? data.followedWalls : [],

    blockedUserIds: Array.isArray(data.blockedUserIds) ? data.blockedUserIds : [],
    friendIds: Array.isArray(data.friendIds) ? data.friendIds : [],
    outgoingFriendRequests: Array.isArray(data.outgoingFriendRequests) ? data.outgoingFriendRequests : [],
    incomingFriendRequests: Array.isArray(data.incomingFriendRequests) ? data.incomingFriendRequests : [],
    joinedGroupIds: Array.isArray(data.joinedGroupIds) ? data.joinedGroupIds : [],

    socialLinks: links,

    createdAt: data.createdAt ?? null,
    updatedAt: data.updatedAt ?? null,
  };

  if (typeof data.claimsVersion === 'number') {
    (profile as any).claimsVersion = data.claimsVersion;
  }

  // Aliased flag for UI
  (profile as any).isVerifiedBusiness = !!(data.isVerifiedBusiness ?? data.businessVerified);

  // Counters with safe fallbacks
  const followersCount = toInt(
    data.followersCount,
    Array.isArray(data.followers) ? data.followers.length : 0
  );
  const reachCount = toInt(data.reachCount, 0);
  const communityCount = toInt(
    data.communityCount,
    Array.isArray(data.friendIds) ? data.friendIds.length : 0
  );
  const memoriesCount = toInt(
    data.memoriesCount ?? data.postsCount ?? data.imagesCount,
    0
  );

  (profile as any).followersCount = followersCount;
  (profile as any).reachCount = reachCount;
  (profile as any).communityCount = communityCount;
  (profile as any).memoriesCount = memoriesCount;

  return profile;
}

/* ------------------------------------------------------------------ *
 *                             Services
 * ------------------------------------------------------------------ */

/**
 * Create a new user profile and reserve a unique handle.
 * Returns { success, handle?, userId?, message? }
 */
export async function createUserProfile(input: {
  uid: string;
  email: string;
  isBusiness: boolean;
  firstName?: string | null;
  lastName?: string | null;
  companyName?: string | null;
  photoURL?: string | null;
  handleBase?: string | null; // optional hint; server ensures uniqueness
  userId?: string | null;     // optional canonical Firestore doc id
}): Promise<{ success: boolean; handle?: string; userId?: string; message?: string }> {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  const uid = input.uid;
  if (!uid || !input.email) {
    return { success: false, message: 'Missing uid or email.' };
  }

  const normalizedFirst = (input.firstName || '').trim() || null;
  const normalizedLast = (input.lastName || '').trim() || null;
  const normalizedCompany = (input.companyName || '').trim() || null;

  // Derive display name
  const displayName = input.isBusiness
    ? (normalizedCompany || normalizedFirst || '')
    : `${normalizedFirst || ''} ${normalizedLast || ''}`.trim();

  if (!displayName) {
    return { success: false, message: 'Display name is required.' };
  }

  // Build a base handle (server-side)
  const base =
    (input.handleBase && toHandleBaseFromName(input.handleBase)) ||
    (input.isBusiness
      ? toHandleBaseFromName(normalizedCompany || normalizedFirst || '')
      : toHandleBaseFromFirstLast(normalizedFirst, normalizedLast));

  // Ensure we have a valid candidate to start from
  const baseCandidate = base || 'user';

  // Choose Firestore doc id (userId-first, fallback to uid); normalize requested id to lowercase
  const requestedUserId = (input.userId || '').trim().toLowerCase();
  const userId = requestedUserId || uid;

  try {
    const userRef = adminDb.collection(USER_PROFILE_COLLECTION).doc(userId);

    // Derive a unique handle (without @)
    const uniqueHandle = await getUniqueHandle(baseCandidate);

    // Validate the chosen handle (server-side)
    if (!HANDLE_REGEX.test(uniqueHandle)) {
      return { success: false, message: 'Invalid handle.' };
    }

    const handleRef = adminDb.collection(HANDLES_COLLECTION).doc(handleDocId(uniqueHandle));

    await adminDb.runTransaction(async (tx) => {
      // If a user doc already exists:
      const existingUserSnap = await tx.get(userRef);
      if (existingUserSnap.exists) {
        const ownerUid = existingUserSnap.data()?.uid as string | undefined;
        if (ownerUid && ownerUid !== uid) {
          throw new Error('UserId already belongs to a different user.');
        }
        // Idempotent: do not overwrite; return after txn
        return;
      }

      const handleSnap = await tx.get(handleRef);
      if (handleSnap.exists) {
        throw new Error('Handle already taken.');
      }

      const now = FieldValue.serverTimestamp();

      // ID-first shape with nullable fields — include the business fields
      const createDoc: FirebaseFirestore.DocumentData = {
        id: userId,            // canonical userId (doc id)
        uid,                   // store auth uid as a field
        handle: uniqueHandle,  // stored WITHOUT '@'
        name: displayName,
        email: input.email,
        role: 'user',
        isBusiness: !!input.isBusiness,
        businessVerified: false,

        // Persist these so hydrateProfile satisfies UserProfile
        firstName: input.isBusiness ? null : normalizedFirst,
        lastName: input.isBusiness ? null : normalizedLast,
        companyName: input.isBusiness ? (normalizedCompany || normalizedFirst) : null,

        avatarUrl: input.photoURL ?? null,
        photoURL:  input.photoURL ?? null,

        bio: null,
        interests: [],

        location: null,
        city: null,
        state: null,
        country: null,

        dateOfBirth: null,
        pinnedWallSlugs: [],
        followedWallSlugs: [],

        blockedUserIds: [],
        friendIds: [],
        outgoingFriendRequests: [],
        incomingFriendRequests: [],
        joinedGroupIds: [],

        socialLinks: {
          instagram: null,
          facebook: null,
          x: null,
          linkedin: null,
          youtube: null,
          tiktok: null,
        },

        // Seed counters to 0 so UI remains stable
        followersCount: 0,
        reachCount: 0,
        communityCount: 0,
        memoriesCount: 0,

        claimsVersion: 0,
        createdAt: now,
        updatedAt: now,
      };

      tx.set(userRef, createDoc, { merge: false });
      tx.set(handleRef, { uid, createdAt: now });
    });

    // Read fresh doc to return canonical handle/id (works for idempotent case too)
    const fresh = await adminDb.collection(USER_PROFILE_COLLECTION).doc(userId).get();
    if (!fresh.exists) {
      return { success: false, message: 'Failed to create user profile.' };
    }
    const data = fresh.data() || {};
    const handle = String(data.handle || uniqueHandle || '').toLowerCase();

    return { success: true, handle, userId };
  } catch (error: any) {
    if (error?.message?.includes('Handle already taken')) {
      return { success: false, message: 'Handle already taken.' };
    }
    if (error?.message?.includes('UserId already belongs to a different user')) {
      return { success: false, message: 'Requested userId is already in use.' };
    }
    console.error('Error creating user profile:', error);
    return { success: false, message: 'Failed to create user profile.' };
  }
}

export async function getUserProfile(userId: string): Promise<UserProfile | null> {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  if (!userId) return null;

  try {
    const snap = await adminDb.collection(USER_PROFILE_COLLECTION).doc(userId).get();
    if (!snap.exists) return null;

    return hydrateProfile(snap.id, snap.data() || {});
  } catch (error) {
    console.error(`Error fetching user profile for ${userId}:`, error);
    return null;
  }
}

/** SERVER-ONLY helper. */
export async function backfillUserProfilePhoto(
  userId: string,
  photoURL: string
): Promise<{ success: boolean; message?: string }> {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  try {
    const ref = adminDb.collection(USER_PROFILE_COLLECTION).doc(userId);
    const snap = await ref.get();
    if (!snap.exists) return { success: false, message: 'User not found.' };

    const data = hydrateProfile(snap.id, snap.data());
    if (data?.avatarUrl) {
      return { success: false, message: 'Avatar URL already exists.' };
    }

    await ref.update({
      avatarUrl: photoURL,
      photoURL,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { success: true };
  } catch (error) {
    console.error('Error backfilling user photo:', error);
    return { success: false, message: 'Failed to backfill photo.' };
  }
}

export async function sendFriendRequest(fromUserId: string, toUserId: string) {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  if (!fromUserId || !toUserId || fromUserId === toUserId) return;

  // Guard against blocked relationships
  const [fromSnap, toSnap] = await Promise.all([
    adminDb.collection(USER_PROFILE_COLLECTION).doc(fromUserId).get(),
    adminDb.collection(USER_PROFILE_COLLECTION).doc(toUserId).get(),
  ]);
  if (!fromSnap.exists || !toSnap.exists) return;

  const fromData = hydrateProfile(fromSnap.id, fromSnap.data());
  const toData   = hydrateProfile(toSnap.id, toSnap.data());

  const fromBlocked = Array.isArray(fromData.blockedUserIds) && fromData.blockedUserIds.includes(toUserId);
  const toBlocked   = Array.isArray(toData.blockedUserIds) && toData.blockedUserIds.includes(fromUserId);
  if (fromBlocked || toBlocked) return;

  const fromRef = adminDb.collection(USER_PROFILE_COLLECTION).doc(fromUserId);
  const toRef   = adminDb.collection(USER_PROFILE_COLLECTION).doc(toUserId);

  const batch = adminDb.batch();
  batch.update(fromRef, { outgoingFriendRequests: FieldValue.arrayUnion(toUserId) });
  batch.update(toRef,   { incomingFriendRequests: FieldValue.arrayUnion(fromUserId) });
  await batch.commit();

  const alreadyPending =
    (fromData.outgoingFriendRequests || []).includes(toUserId) ||
    (toData.incomingFriendRequests || []).includes(fromUserId);
  if (alreadyPending) return;

  await enqueueSocialNotification({
    recipientId: toUserId,
    actorId: fromData.id,                 // use id, not uid
    type: 'friend_request',
    title: `${fromData.name} sent you a friend request.`,
  });

  revalidatePath(`/profile/${toUserId}`);
}

export async function acceptFriendRequest(userId: string, requesterId: string) {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  if (!userId || !requesterId || userId === requesterId) return;

  const userRef      = adminDb.collection(USER_PROFILE_COLLECTION).doc(userId);
  const requesterRef = adminDb.collection(USER_PROFILE_COLLECTION).doc(requesterId);

  const batch = adminDb.batch();
  batch.update(userRef, {
    friendIds: FieldValue.arrayUnion(requesterId),
    incomingFriendRequests: FieldValue.arrayRemove(requesterId),
  });
  batch.update(requesterRef, {
    friendIds: FieldValue.arrayUnion(userId),
    outgoingFriendRequests: FieldValue.arrayRemove(userId),
  });
  await batch.commit();

  const user = await getUserProfile(userId);
  if (user) {
    await enqueueSocialNotification({
      recipientId: requesterId,
      actorId: user.id,                   // use id, not uid
      type: 'friend_request_accepted',
      title: `${user.name} accepted your friend request.`,
    });
  }

  revalidatePath(`/profile/${userId}`);
  revalidatePath(`/profile/${requesterId}`);
}

export async function declineFriendRequest(userId: string, requesterId: string) {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  if (!userId || !requesterId || userId === requesterId) return;

  const userRef      = adminDb.collection(USER_PROFILE_COLLECTION).doc(userId);
  const requesterRef = adminDb.collection(USER_PROFILE_COLLECTION).doc(requesterId);

  const batch = adminDb.batch();
  batch.update(userRef,      { incomingFriendRequests: FieldValue.arrayRemove(requesterId) });
  batch.update(requesterRef, { outgoingFriendRequests: FieldValue.arrayRemove(userId) });
  await batch.commit();

  revalidatePath(`/profile/${userId}`);
  revalidatePath(`/profile/${requesterId}`);
}

export async function removeFriend(userId1: string, userId2: string) {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  if (!userId1 || !userId2 || userId1 === userId2) return;

  const ref1 = adminDb.collection(USER_PROFILE_COLLECTION).doc(userId1);
  const ref2 = adminDb.collection(USER_PROFILE_COLLECTION).doc(userId2);

  const batch = adminDb.batch();
  batch.update(ref1, { friendIds: FieldValue.arrayRemove(userId2) });
  batch.update(ref2, { friendIds: FieldValue.arrayRemove(userId1) });
  await batch.commit();

  revalidatePath(`/profile/${userId1}`);
  revalidatePath(`/profile/${userId2}`);
}

export async function blockUser(blockingUserId: string, blockedUserId: string) {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  if (!blockingUserId || !blockedUserId || blockingUserId === blockedUserId) return;

  const blockingRef = adminDb.collection(USER_PROFILE_COLLECTION).doc(blockingUserId);
  const blockedRef  = adminDb.collection(USER_PROFILE_COLLECTION).doc(blockedUserId);

  const batch = adminDb.batch();
  batch.update(blockingRef, {
    blockedUserIds: FieldValue.arrayUnion(blockedUserId),
    friendIds: FieldValue.arrayRemove(blockedUserId),
    outgoingFriendRequests: FieldValue.arrayRemove(blockedUserId),
    incomingFriendRequests: FieldValue.arrayRemove(blockedUserId),
  });
  batch.update(blockedRef, {
    friendIds: FieldValue.arrayRemove(blockingUserId),
    incomingFriendRequests: FieldValue.arrayRemove(blockingUserId),
    outgoingFriendRequests: FieldValue.arrayRemove(blockingUserId),
  });
  await batch.commit();

  revalidatePath(`/profile/${blockingUserId}`);
  revalidatePath(`/profile/${blockedUserId}`);
}

export async function unblockUser(unblockingUserId: string, unblockedUserId: string) {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  if (!unblockingUserId || !unblockedUserId || unblockingUserId === unblockedUserId) return;

  await adminDb
    .collection(USER_PROFILE_COLLECTION)
    .doc(unblockingUserId)
    .update({ blockedUserIds: FieldValue.arrayRemove(unblockedUserId) });

  revalidatePath(`/profile/${unblockingUserId}`);
}

/**
 * Accepts `Partial<UserProfile>` (nullable fields allowed).
 * - If `handle` is present, perform safe transactional change with reservation.
 * - Otherwise, update `rest` fields directly.
 * - Returns the updated profile.
 */
export async function updateUserProfile(userId: string, updates: Partial<UserProfile>): Promise<UserProfile> {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  // Validate all but the handle (validator intentionally blocks handle changes)
  const { handle: _handleForTxn, ...toValidate } = (updates || {}) as Record<string, any>;
  validateUserProfileUpdates(toValidate);

  // Prevent accidental edits to immutable fields; support transactional handle change
  const {
    id: _id,                 // ← do not write `id`
    uid: _uid,               // ← do not write `uid`
    createdAt: _createdAt,   // ← do not write `createdAt`
    handle: newHandleRaw,
    ...rest
  } = updates as any;

  const { bannerUrl: _deprecatedBanner, ...safeRestRaw } = (rest || {}) as Record<string, any>;
  const safeRest = pruneUndefined(safeRestRaw);

  // If handle is changing, do it safely with a transaction
  if (typeof newHandleRaw === 'string' && newHandleRaw.trim().length > 0) {
    const newHandleBare = normalizeHandle(newHandleRaw);

    // Validate new handle
    if (!HANDLE_REGEX.test(newHandleBare)) {
      throw new Error('Invalid handle');
    }

    await adminDb.runTransaction(async (tx) => {
      const userRef = adminDb.collection(USER_PROFILE_COLLECTION).doc(userId);
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists) throw new Error('User not found');

      const currentHandle: string | undefined = userSnap.data()?.handle;
      if (currentHandle === newHandleBare) {
        tx.update(userRef, { ...safeRest, updatedAt: FieldValue.serverTimestamp() });
        return;
      }

      const newHandleRef = adminDb.collection(HANDLES_COLLECTION).doc(handleDocId(newHandleBare));
      const newHandleSnap = await tx.get(newHandleRef);
      if (newHandleSnap.exists) {
        throw new Error('Handle already taken');
      }

      // Reserve new handle and release old, then update user
      tx.create(newHandleRef, { uid: userSnap.data()?.uid ?? userId, createdAt: FieldValue.serverTimestamp() });
      if (currentHandle) {
        const oldHandleRef = adminDb.collection(HANDLES_COLLECTION).doc(handleDocId(currentHandle));
        tx.delete(oldHandleRef);
      }

      tx.update(userRef, {
        ...safeRest,
        handle: newHandleBare, // stored WITHOUT '@'
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    // Revalidate any pages depending on this profile/handle
    revalidatePath(`/profile/${userId}`);
    revalidatePath(`/@${normalizeHandle(newHandleRaw)}`);
  } else {
    await adminDb.collection(USER_PROFILE_COLLECTION).doc(userId).update({
      ...safeRest,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  // Return fresh profile after update
  const fresh = await adminDb.collection(USER_PROFILE_COLLECTION).doc(userId).get();
  if (!fresh.exists) throw new Error('User not found after update');
  return hydrateProfile(fresh.id, fresh.data() || {});
}

const MAX_HANDLE_ATTEMPTS = 10_000;

export async function getUniqueHandle(baseHandle: string): Promise<string> {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  const core = normalizeHandle(baseHandle);
  if (!core) throw new Error('Invalid handle base.');
  const prefix = core;
  let candidate = prefix;
  for (let i = 0; i < MAX_HANDLE_ATTEMPTS; i++) {
    const docRef = adminDb.collection(HANDLES_COLLECTION).doc(candidate);
    const docSnap = await docRef.get();
    if (!docSnap.exists) return candidate;
    candidate = `${prefix}${i + 1}`;
  }
  throw new Error('Unable to generate a unique handle.');
}

export type AuthClaims = { uid: string; role?: string; businessVerified?: boolean } | null;

export async function setUserBusinessClaims(
  uid: string,
  opts: { role: 'business-admin' | 'businessVerified'; businessVerified?: boolean }
): Promise<{ success: boolean; message?: string }> {
  try {
    await ensureAdminReady();
    const { adminAuth, adminDb } = getFirebaseAdmin();

    const claims = {
      role: opts.role,
      businessVerified: opts.businessVerified ?? (opts.role === 'businessVerified'),
    };
    await adminAuth.setCustomUserClaims(uid, claims);

    // Mirror to Firestore for UI purposes, and bump claimsVersion so clients refresh
    const userId = await getUserIdByUid(uid);
    if (!userId) {
      return { success: false, message: 'User profile not found for uid' };
    }

    await adminDb.collection(USER_PROFILE_COLLECTION).doc(userId).update({
      role: claims.role,
      businessVerified: claims.businessVerified,
      claimsVersion: FieldValue.increment(1),
      lastClaimsUpdatedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return { success: true };
  } catch (e) {
    console.error('[setUserBusinessClaims] failed', e);
    return { success: false, message: 'Failed to set claims' };
  }
}

export async function getUserClaims(uid: string): Promise<AuthClaims> {
  try {
    await ensureAdminReady();
    const { adminAuth } = getFirebaseAdmin();

    const userRecord = await adminAuth.getUser(uid);
    const claims = userRecord.customClaims || {};
    return { uid, role: claims.role as any, businessVerified: !!claims.businessVerified };
  } catch {
    return null;
  }
}
