// src/services/follow-service.ts
'use server';

import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';

const USERS = 'users'; // user profiles
// Using subcollections: /users/{uid}/followers/{followerId} and /users/{uid}/following/{targetId}

export async function followUser(actorId: string, targetId: string): Promise<{ ok: boolean }> {
  if (!actorId || !targetId || actorId === targetId) return { ok: false };

  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  const followerRef  = adminDb.collection(USERS).doc(targetId).collection('followers').doc(actorId);
  const followingRef = adminDb.collection(USERS).doc(actorId).collection('following').doc(targetId);

  await Promise.all([
    followerRef.set({ createdAt: FieldValue.serverTimestamp() }, { merge: true }),
    followingRef.set({ createdAt: FieldValue.serverTimestamp() }, { merge: true }),
    // Optional counter caches on profile doc:
    adminDb
      .collection(USERS)
      .doc(targetId)
      .update({ followersCount: FieldValue.increment(1) })
      .catch(() => {}),
  ]);

  return { ok: true };
}

export async function unfollowUser(actorId: string, targetId: string): Promise<{ ok: boolean }> {
  if (!actorId || !targetId || actorId === targetId) return { ok: false };

  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  const followerRef  = adminDb.collection(USERS).doc(targetId).collection('followers').doc(actorId);
  const followingRef = adminDb.collection(USERS).doc(actorId).collection('following').doc(targetId);

  await Promise.all([
    followerRef.delete().catch(() => {}),
    followingRef.delete().catch(() => {}),
    adminDb
      .collection(USERS)
      .doc(targetId)
      .update({ followersCount: FieldValue.increment(-1) })
      .catch(() => {}),
  ]);

  return { ok: true };
}

export async function isFollowing(actorId: string, targetId: string): Promise<boolean> {
  if (!actorId || !targetId || actorId === targetId) return false;

  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  const doc = await adminDb
    .collection(USERS)
    .doc(actorId)
    .collection('following')
    .doc(targetId)
    .get();

  return doc.exists;
}

export async function getFollowersCount(userId: string): Promise<number> {
  if (!userId) return 0;

  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  // Prefer cached field on profile; fallback to counting subcollection
  const profile = await adminDb
    .collection(USERS)
    .doc(userId)
    .get()
    .catch(() => null);

  const cached = profile?.data()?.followersCount;
  if (typeof cached === 'number') return cached;

  const snap = await adminDb
    .collection(USERS)
    .doc(userId)
    .collection('followers')
    .limit(1_000)
    .get()
    .catch(() => null);

  return snap ? snap.size : 0;
}
