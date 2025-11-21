// src/services/group-service.ts
'use server';

import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import type { Group } from '@/types/group';
import { getWallCategoryBySlug } from '@/services/wall-service';
import { moderateText } from '@/services/content-service';
import { isValid, isFuture, parseISO, startOfDay, endOfDay } from 'date-fns';
import {
  FieldValue,
  type DocumentSnapshot,
  type Query,
  type DocumentData,
  Timestamp,
} from 'firebase-admin/firestore';
import { z } from 'zod';

/* ─────────────────────────────────────────────
 * Helpers
 * ────────────────────────────────────────────*/

// normalize anything -> Firestore Timestamp (or undefined)
function toTimestamp(
  value?: string | Date | FirebaseFirestore.Timestamp | null
): FirebaseFirestore.Timestamp | undefined {
  if (!value) return undefined;

  // Already a Firestore Timestamp?
  if (
    typeof (value as any)?.toDate === 'function' &&
    typeof (value as any)?.toMillis === 'function'
  ) {
    return value as FirebaseFirestore.Timestamp;
  }

  if (value instanceof Date) {
    return Timestamp.fromDate(value) as unknown as FirebaseFirestore.Timestamp;
  }

  // string: try to parse ISO or YYYY-MM-DD
  const d = new Date(value as string);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid eventDate: ${value}`);
  }
  return Timestamp.fromDate(d) as unknown as FirebaseFirestore.Timestamp;
}

function normalize24hTimeMaybe(t?: string | null): string | undefined {
  if (!t) return undefined;
  const s = t.trim();
  // 24h "HH:mm"
  const m24 = s.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (m24) return `${m24[1].padStart(2, '0')}:${m24[2]}`;
  // 12h "h:mm am/pm"
  const m12 = s.match(/^(\d{1,2}):([0-5]\d)\s*([ap]m)$/i);
  if (!m12) return undefined;

  let hh = parseInt(m12[1], 10) % 12;          // <- changed to let
  if (m12[3].toLowerCase() === 'pm') hh += 12;

  return `${String(hh).padStart(2, '0')}:${m12[2]}`;
}


const GROUPS_COLLECTION = 'groups';

const groupUpdateSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  description: z.string().min(1).max(1000).optional(),
  activityType: z.string().optional(),
  associatedWall: z.string().optional(),
  location: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  country: z.string().optional(),
  maxParticipants: z.number().min(1).max(100).optional(),
  isRecurring: z.boolean().optional(),
  // allow string | Date | Timestamp-like; we'll normalize with toTimestamp
  eventDate: z.union([z.string(), z.date(), z.any()]).optional(),
  eventTime: z.string().optional(), // "HH:mm"
  frequency: z.string().optional(),
  suggestedTime: z.string().optional(), // "HH:mm"
  imageUrl: z.string().url().optional(),
});

interface GroupFilters {
  type?: 'all' | 'recurring' | 'non-recurring';
  activity?: string;
  location?: string; // prefix match
  date?: Date; // filter to a specific day
}

/* ─────────────────────────────────────────────
 * ✅ Group Creation with Validation
 * ────────────────────────────────────────────*/
export async function createGroupWithValidation(
  uid: string,
  data: Partial<Group>
): Promise<{ success: boolean; groupId?: string; errors?: string[]; message?: string }> {
  const errors: string[] = [];

  const {
    name,
    description,
    groupType,
    associatedWall,
    location,
    city,
    state,
    eventDate,
    maxParticipants,
  } = data;

  // Required fields
  if (!name) errors.push('Name is required.');
  if (!description) errors.push('Description is required.');
  if (!groupType) errors.push('Group type is required.');
  if (!location) errors.push('Location is required.');
  if (!city) errors.push('City is required.');
  if (!state) errors.push('State is required.');

  // Group type
  if (groupType && groupType !== 'squad' && groupType !== 'venture') {
    errors.push('Invalid group type. Must be squad or venture.');
  }

  // Participants
  if (typeof maxParticipants === 'number') {
    if (maxParticipants < 1 || maxParticipants > 100) {
      errors.push('Max participants must be between 1 and 100.');
    }
  }

  // Event date (required for ventures)
  if (groupType === 'venture') {
    if (!eventDate) {
      errors.push('Event date is required for ventures.');
    } else {
      const parsedDate =
        typeof eventDate === 'string' && eventDate !== ''
          ? parseISO(eventDate)
          : eventDate instanceof Date
          ? eventDate
          : (eventDate as any)?.toDate?.() // Timestamp -> Date
          ?? undefined;

      if (!parsedDate || !isValid(parsedDate)) {
        errors.push('Invalid event date.');
      } else if (!isFuture(parsedDate)) {
        errors.push('Event date must be in the future.');
      }
    }
  }

  // Wall category existence
  if (associatedWall) {
    try {
      const wall = await getWallCategoryBySlug(associatedWall);
      if (!wall) errors.push(`Wall category '${associatedWall}' does not exist.`);
    } catch {
      errors.push('Failed to validate wall category.');
    }
  }

  // (Optional) AI moderation (kept commented until you want strict enforcement)
  // const nameModeration = await moderateText(name ?? '');
  // const nameAllowed = (nameModeration as any)?.allowed ?? (nameModeration as any)?.isSafe ?? true;
  // if (!nameAllowed) errors.push('Group name contains inappropriate content.');
  //
  // const descModeration = await moderateText(description ?? '');
  // const descAllowed = (descModeration as any)?.allowed ?? (descModeration as any)?.isSafe ?? true;
  // if (!descAllowed) errors.push('Group description contains inappropriate content.');

  if (errors.length > 0) {
    return {
      success: false,
      errors,
      message: 'Validation failed. Please correct the highlighted fields.',
    };
  }

  // Ensure organizer & core fields are set
  const isRecurring = data.isRecurring ?? data.groupType === 'squad';
  const normalized: Partial<Group> = {
    ...data,
    organizerId: data.organizerId ?? uid,
    isRecurring,
    eventDate: toTimestamp(data.eventDate ?? eventDate),
    eventTime: normalize24hTimeMaybe((data as any).eventTime),
    suggestedTime: normalize24hTimeMaybe((data as any).suggestedTime),
  };

  return await createGroup(normalized);
}

/* ─────────────────────────────────────────────
 * ✅ Group Creation (Firestore write)
 * ────────────────────────────────────────────*/
export async function createGroup(
  group: Partial<Group>
): Promise<{ success: boolean; groupId?: string; message?: string }> {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    const organizerId = group.organizerId ?? (group as any).uid ?? null;

    // include host in participants for consistent capacity/counts
    const baseParticipants = Array.isArray(group.participantIds)
      ? group.participantIds
      : [];
    const participantIds = organizerId
      ? Array.from(new Set([...baseParticipants, organizerId]))
      : baseParticipants;

    const now = FieldValue.serverTimestamp();

    const groupData = {
      ...group,
      organizerId,
      isRecurring: group.isRecurring ?? group.groupType === 'squad',
      participantIds,
      memberCount: participantIds.length, // keep an explicit count for UI
      pendingRequests: group.pendingRequests ?? [],
      interestedUserIds: group.interestedUserIds ?? [],
      city: group.city ?? null,
      state: group.state ?? null,
      country: group.country ?? null,
      fromEvent: (group as any).fromEvent ?? null,

      // normalize date/time storage:
      eventDate: toTimestamp(group.eventDate as any) ?? null,
      eventTime: normalize24hTimeMaybe((group as any).eventTime) ?? null,
      suggestedTime: normalize24hTimeMaybe((group as any).suggestedTime) ?? null,

      createdAt: now,
      updatedAt: now,
    };

    const docRef = await adminDb.collection(GROUPS_COLLECTION).add(groupData);
    return { success: true, groupId: docRef.id };
  } catch (error) {
    console.error('Error creating group:', error);
    return {
      success: false,
      message: error instanceof Error ? error.message : 'Unknown error occurred.',
    };
  }
}

/* ─────────────────────────────────────────────
 * ✅ Group Queries
 * ────────────────────────────────────────────*/
export async function getGroups(
  filters: GroupFilters = {},
  limitNum = 9,
  lastVisible: DocumentSnapshot | null = null
): Promise<{ groups: Group[]; lastVisible: DocumentSnapshot | null }> {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    let query: Query<DocumentData> = adminDb.collection(GROUPS_COLLECTION);

    // type
    if (filters.type === 'recurring') {
      query = query.where('isRecurring', '==', true);
    } else if (filters.type === 'non-recurring') {
      query = query.where('isRecurring', '==', false);
    }

    // activity
    if (filters.activity) {
      query = query.where('activityType', '==', filters.activity);
    }

    const useLocationRange = !!filters.location;
    const useDateRange = !!filters.date;

    // location prefix search (ranged filter → first orderBy must match)
    if (useLocationRange) {
      const prefix = filters.location!;
      query = query
        .where('location', '>=', prefix)
        .where('location', '<=', `${prefix}\uf8ff`)
        .orderBy('location');
    }

    // date == specific day → Timestamp range
    if (useDateRange) {
      const sTs = Timestamp.fromDate(startOfDay(filters.date!));
      const eTs = Timestamp.fromDate(endOfDay(filters.date!));
      query = query.where('eventDate', '>=', sTs).where('eventDate', '<=', eTs);

      if (!useLocationRange) {
        query = query.orderBy('eventDate', 'asc');
      } else {
        // optional secondary orderBy requires a composite index:
        // query = query.orderBy('eventDate', 'asc');
      }
    }

    // default ordering if no range filters
    if (!useLocationRange && !useDateRange) {
      query = query.orderBy('createdAt', 'desc');
    }

    if (lastVisible) {
      query = query.startAfter(lastVisible);
    }

    query = query.limit(limitNum);

    const snapshot = await query.get();
    if (snapshot.empty) {
      return { groups: [], lastVisible: null };
    }

    const groups = snapshot.docs.map(
      (doc) => ({ id: doc.id, ...doc.data() } as Group)
    );
    const newLastVisible = snapshot.docs[snapshot.docs.length - 1];

    return { groups, lastVisible: newLastVisible };
  } catch (error) {
    console.error('Error fetching groups:', error);
    return { groups: [], lastVisible: null };
  }
}

export async function getGroupsForUser(userId: string): Promise<Group[]> {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    // Primary: participantIds (current)
    const snap1 = await adminDb
      .collection(GROUPS_COLLECTION)
      .where('participantIds', 'array-contains', userId)
      .get();

    // Legacy: memberIds (older docs)
    const snap2 = await adminDb
      .collection(GROUPS_COLLECTION)
      .where('memberIds', 'array-contains', userId)
      .get();

    const map = new Map<string, Group>();
    snap1.docs.forEach((d) => map.set(d.id, { id: d.id, ...d.data() } as Group));
    snap2.docs.forEach((d) => {
      if (!map.has(d.id)) map.set(d.id, { id: d.id, ...d.data() } as Group);
    });

    return Array.from(map.values());
  } catch (error) {
    console.error(`Error fetching groups for user ${userId}:`, error);
    return [];
  }
}

/* ─────────────────────────────────────────────
 * ✅ NEW: Profile Stats & Manage Visibility
 * ────────────────────────────────────────────*/

/**
 * Return personal-profile counts:
 * - squadsCount: member of squads (isRecurring === true)
 * - venturesCount: member of ventures (isRecurring === false)
 * - eventsCount: member of upcoming non-recurring events (eventDate >= today)
 */
export async function getPersonalProfileStats(
  userId: string
): Promise<{ squadsCount: number; venturesCount: number; eventsCount: number }> {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    const snapshot = await adminDb
      .collection(GROUPS_COLLECTION)
      .where('participantIds', 'array-contains', userId)
      .get();

    const todayStart = startOfDay(new Date());
    let squadsCount = 0;
    let venturesCount = 0;
    let eventsCount = 0;

    snapshot.docs.forEach((doc) => {
      const g = { id: doc.id, ...(doc.data() as any) };
      const isRecurring = !!g.isRecurring;
      if (isRecurring) squadsCount += 1;
      else venturesCount += 1;

      // events = upcoming non-recurring the user is part of
      if (!isRecurring) {
        const ts = g.eventDate as FirebaseFirestore.Timestamp | null | undefined;
        const date = ts && typeof (ts as any).toDate === 'function' ? ts.toDate() : null;
        if (date && date >= todayStart) {
          eventsCount += 1;
        }
      }
    });

    return { squadsCount, venturesCount, eventsCount };
  } catch (err) {
    console.error(`[getPersonalProfileStats] failed for ${userId}`, err);
    return { squadsCount: 0, venturesCount: 0, eventsCount: 0 };
  }
}

/**
 * Upcoming non-recurring events HOSTED by this user.
 * Used by profile "Upcoming events" for businesses and by manage context.
 */
export async function getHostedUpcomingEvents(
  userId: string,
  limitNum = 6
): Promise<Group[]> {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    const nowStart = startOfDay(new Date());
    const q = await adminDb
      .collection(GROUPS_COLLECTION)
      .where('organizerId', '==', userId)
      .where('isRecurring', '==', false)
      .where('eventDate', '>=', Timestamp.fromDate(nowStart))
      .orderBy('eventDate', 'asc')
      .limit(limitNum)
      .get();

    return q.docs.map((d) => ({ id: d.id, ...d.data() } as Group));
  } catch (err) {
    console.error(`[getHostedUpcomingEvents] failed for ${userId}`, err);
    return [];
  }
}

/**
 * Host/attendee context used to toggle "Manage" visibility.
 * hostsAny: user organizes any group (past or future)
 * attendingAny: user is a participant in any group
 */
export async function getManageVisibility(
  userId: string
): Promise<{ hostsAny: boolean; attendingAny: boolean }> {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    const [hostSnap, attendeeSnap] = await Promise.all([
      adminDb.collection(GROUPS_COLLECTION).where('organizerId', '==', userId).limit(1).get(),
      adminDb.collection(GROUPS_COLLECTION).where('participantIds', 'array-contains', userId).limit(1).get(),
    ]);
    return { hostsAny: !hostSnap.empty, attendingAny: !attendeeSnap.empty };
  } catch (err) {
    console.error(`[getManageVisibility] failed for ${userId}`, err);
    return { hostsAny: false, attendingAny: false };
  }
}

/* ─────────────────────────────────────────────
 * ✅ Membership Management
 * ────────────────────────────────────────────*/
export async function addMember(
  groupId: string,
  userId: string
): Promise<{ success: boolean; message?: string }> {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  const groupRef = adminDb.collection(GROUPS_COLLECTION).doc(groupId);
  const snap = await groupRef.get();
  const group = snap.data() as any;

  if (!group) return { success: false, message: 'Group not found.' };

  const participantIds: string[] = group.participantIds ?? [];
  const maxParticipants: number = group.maxParticipants ?? 100;

  if (participantIds.includes(userId)) {
    return { success: false, message: 'User already a member.' };
  }

  if (participantIds.length >= maxParticipants) {
    return { success: false, message: 'Group is full.' };
  }

  await groupRef.update({
    participantIds: FieldValue.arrayUnion(userId),
    pendingRequests: FieldValue.arrayRemove(userId),
    memberCount: FieldValue.increment(1),
    updatedAt: FieldValue.serverTimestamp(),
  });

  await groupRef.collection('logs').add({
    action: 'member_added',
    targetUserId: userId,
    performedBy: 'system_or_host',
    timestamp: FieldValue.serverTimestamp(),
  });

  return { success: true };
}

export async function respondToJoinRequest(
  groupId: string,
  hostId: string,
  userId: string,
  accept: boolean
): Promise<{ success: boolean; message?: string }> {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  const groupRef = adminDb.collection(GROUPS_COLLECTION).doc(groupId);
  const groupSnap = await groupRef.get();
  const group = groupSnap.data() as any;

  if (!group) return { success: false, message: 'Group not found.' };

  if (group.organizerId !== hostId) {
    return { success: false, message: 'Only the organizer can respond to join requests.' };
  }

  if (accept) {
    await groupRef.update({
      participantIds: FieldValue.arrayUnion(userId),
      pendingRequests: FieldValue.arrayRemove(userId),
      memberCount: FieldValue.increment(1),
      updatedAt: FieldValue.serverTimestamp(),
    });

    await groupRef.collection('logs').add({
      action: 'join_accepted',
      targetUserId: userId,
      performedBy: hostId,
      timestamp: FieldValue.serverTimestamp(),
    });

    return { success: true, message: 'Join request accepted.' };
  } else {
    await groupRef.update({
      pendingRequests: FieldValue.arrayRemove(userId),
      updatedAt: FieldValue.serverTimestamp(),
    });

    await groupRef.collection('logs').add({
      action: 'join_declined',
      targetUserId: userId,
      performedBy: hostId,
      timestamp: FieldValue.serverTimestamp(),
    });

    return { success: true, message: 'Join request declined.' };
  }
}

export async function declineJoinRequest(
  groupId: string,
  hostId: string,
  userId: string
): Promise<{ success: boolean; message?: string }> {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  const groupRef = adminDb.collection(GROUPS_COLLECTION).doc(groupId);
  const groupSnap = await groupRef.get();
  const group = groupSnap.data() as any;

  if (!group) return { success: false, message: 'Group not found.' };
  if (group.organizerId !== hostId) {
    return { success: false, message: 'Only the organizer can decline requests.' };
  }

  await groupRef.update({
    pendingRequests: FieldValue.arrayRemove(userId),
    updatedAt: FieldValue.serverTimestamp(),
  });

  await groupRef.collection('logs').add({
    action: 'join_declined',
    targetUserId: userId,
    performedBy: hostId,
    timestamp: FieldValue.serverTimestamp(),
  });

  return { success: true };
}

export async function requestToJoinSquadOrVenture(
  groupId: string,
  userId: string
): Promise<{ success: boolean; message: string }> {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    const groupRef = adminDb.collection(GROUPS_COLLECTION).doc(groupId);
    const groupSnap = await groupRef.get();

    if (!groupSnap.exists) {
      return { success: false, message: 'Group not found.' };
    }

    const group = groupSnap.data() as any;
    const participantIds: string[] = group.participantIds ?? [];
    const pendingRequests: string[] = group.pendingRequests ?? [];
    const maxParticipants: number = group.maxParticipants ?? 100;

    if (participantIds.includes(userId)) {
      return { success: false, message: 'You are already a member of this group.' };
    }

    if (pendingRequests.includes(userId)) {
      return { success: false, message: 'You have already requested to join this group.' };
    }

    if (participantIds.length >= maxParticipants) {
      return { success: false, message: 'This group is full.' };
    }

    await groupRef.update({
      pendingRequests: FieldValue.arrayUnion(userId),
      updatedAt: FieldValue.serverTimestamp(),
    });

    await groupRef.collection('logs').add({
      action: 'join_requested',
      targetUserId: userId,
      performedBy: userId,
      timestamp: FieldValue.serverTimestamp(),
    });

    return { success: true, message: 'Join request sent successfully.' };
  } catch (error) {
    console.error(`[Join Request] Failed for user ${userId} on group ${groupId}:`, error);
    return { success: false, message: 'Failed to send join request.' };
  }
}

export async function expressInterestInSquad(
  groupId: string,
  userId: string
): Promise<{ success: boolean; message: string }> {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    const groupRef = adminDb.collection(GROUPS_COLLECTION).doc(groupId);
    const groupSnap = await groupRef.get();

    if (!groupSnap.exists) {
      return { success: false, message: 'Group not found.' };
    }

    const group = groupSnap.data() as any;
    const interestedUserIds: string[] = group.interestedUserIds ?? [];

    if (interestedUserIds.includes(userId)) {
      return { success: false, message: 'You have already expressed interest in this squad.' };
    }

    await groupRef.update({
      interestedUserIds: FieldValue.arrayUnion(userId),
      updatedAt: FieldValue.serverTimestamp(),
    });

    await groupRef.collection('logs').add({
      action: 'interest_expressed',
      targetUserId: userId,
      performedBy: userId,
      timestamp: FieldValue.serverTimestamp(),
    });

    return { success: true, message: 'Interest expressed successfully.' };
  } catch (error) {
    console.error(`[Interest] Failed for user ${userId} on squad ${groupId}:`, error);
    return { success: false, message: 'Failed to express interest.' };
  }
}

export async function removeMember(
  groupId: string,
  userId: string
): Promise<{ success: boolean; message?: string }> {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    const groupRef = adminDb.collection(GROUPS_COLLECTION).doc(groupId);
    const groupSnap = await groupRef.get();

    if (!groupSnap.exists) {
      return { success: false, message: 'Group not found.' };
    }

    const group = groupSnap.data() as any;
    const currentParticipants: string[] = group.participantIds ?? [];

    if (!currentParticipants.includes(userId)) {
      return { success: false, message: 'User is not a participant of this group.' };
    }

    await groupRef.update({
      participantIds: FieldValue.arrayRemove(userId),
      memberCount: FieldValue.increment(-1),
      updatedAt: FieldValue.serverTimestamp(),
    });

    await groupRef.collection('logs').add({
      action: 'member_removed',
      targetUserId: userId,
      performedBy: 'system_or_host',
      timestamp: FieldValue.serverTimestamp(),
    });

    return { success: true, message: 'Member removed from group.' };
  } catch (error) {
    console.error(`[RemoveMember] Error removing ${userId} from group ${groupId}:`, error);
    return { success: false, message: 'Failed to remove member.' };
  }
}

export async function transferHostRole(
  groupId: string,
  currentHostId: string,
  newHostId: string
): Promise<{ success: boolean; message?: string }> {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    const groupRef = adminDb.collection(GROUPS_COLLECTION).doc(groupId);
    const groupSnap = await groupRef.get();

    if (!groupSnap.exists) {
      return { success: false, message: 'Group not found.' };
    }

    const group = groupSnap.data() as any;

    if (group.organizerId !== currentHostId) {
      return { success: false, message: 'Only the current host can transfer ownership.' };
    }

    const participantIds: string[] = group.participantIds ?? [];
    if (!participantIds.includes(newHostId)) {
      return { success: false, message: 'New host must be a participant of the group.' };
    }

    await groupRef.update({
      organizerId: newHostId,
      updatedAt: FieldValue.serverTimestamp(),
    });

    await groupRef.collection('logs').add({
      action: 'transfer_host',
      from: currentHostId,
      to: newHostId,
      timestamp: FieldValue.serverTimestamp(),
    });

    return { success: true, message: 'Host role transferred.' };
  } catch (error) {
    console.error(`[TransferHost] Error transferring host role:`, error);
    return { success: false, message: 'Failed to transfer host role.' };
  }
}

export async function getGroup(groupId: string): Promise<Group | null> {
  if (!groupId) return null;

  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    const snap = await adminDb.collection(GROUPS_COLLECTION).doc(groupId).get();
    if (!snap.exists) return null;

    const group = snap.data();
    if (!group) return null;

    return { ...(group as Group), id: snap.id };
  } catch (error) {
    console.error(`[getGroup] Error fetching group ${groupId}:`, error);
    return null;
  }
}

export async function updateGroup(
  groupId: string,
  updates: Partial<Group>,
  userId: string
): Promise<{ success: boolean; message?: string }> {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    const validated = groupUpdateSchema.safeParse(updates);
    if (!validated.success) {
      return { success: false, message: 'Invalid update fields.' };
    }

    const cleanUpdates = validated.data as Partial<Group>;

    // Normalize date/time
    if (cleanUpdates.eventDate) {
      cleanUpdates.eventDate = toTimestamp(cleanUpdates.eventDate as any);
    }
    if (cleanUpdates.eventTime) {
      cleanUpdates.eventTime =
        normalize24hTimeMaybe(cleanUpdates.eventTime) ?? cleanUpdates.eventTime;
    }
    if (cleanUpdates.suggestedTime) {
      cleanUpdates.suggestedTime =
        normalize24hTimeMaybe(cleanUpdates.suggestedTime) ?? cleanUpdates.suggestedTime;
    }

    // Fetch existing group
    const groupRef = adminDb.collection(GROUPS_COLLECTION).doc(groupId);
    const snap = await groupRef.get();
    const existing = snap.data() as Group | undefined;

    if (!existing) {
      return { success: false, message: 'Group not found.' };
    }

    if (existing.organizerId !== userId) {
      return { success: false, message: 'Unauthorized. Only the organizer can update the group.' };
    }

    // Moderation checks for changed fields (tolerate both allowed/isSafe)
    if (cleanUpdates.name && cleanUpdates.name !== existing.name) {
      const nameCheck = await moderateText(cleanUpdates.name);
      const nameAllowed =
        (nameCheck as any)?.allowed ?? (nameCheck as any)?.isSafe ?? true;
      if (!nameAllowed) {
        return { success: false, message: 'Group name contains inappropriate content.' };
      }
    }

    if (cleanUpdates.description && cleanUpdates.description !== existing.description) {
      const descCheck = await moderateText(cleanUpdates.description);
      const descAllowed =
        (descCheck as any)?.allowed ?? (descCheck as any)?.isSafe ?? true;
      if (!descAllowed) {
        return { success: false, message: 'Group description contains inappropriate content.' };
      }
    }

    await groupRef.update({
      ...cleanUpdates,
      updatedAt: FieldValue.serverTimestamp(),
    });

    return { success: true };
  } catch (error) {
    console.error(`[updateGroup] ❌ Error updating group ${groupId}:`, error);
    return { success: false, message: 'Failed to update group.' };
  }
}

export async function isGroupAdmin(
  groupId: string,
  userId: string
): Promise<boolean> {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    const groupRef = adminDb.collection(GROUPS_COLLECTION).doc(groupId);
    const snapshot = await groupRef.get();

    if (!snapshot.exists) return false;

    const groupData = snapshot.data() as Group;
    return groupData.organizerId === userId;
  } catch (error) {
    console.error(`[isGroupAdmin] ❌ Failed to check admin status for group ${groupId}:`, error);
    return false;
  }
}

export async function deleteGroup(
  groupId: string
): Promise<{ success: boolean; message?: string }> {
  try {
    await ensureAdminReady();
    const { adminDb, adminStorage } = getFirebaseAdmin();

    const groupRef = adminDb.collection(GROUPS_COLLECTION).doc(groupId);
    const groupSnap = await groupRef.get();

    if (!groupSnap.exists) {
      return { success: false, message: 'Group not found.' };
    }

    const groupData = groupSnap.data() as any;

    // Best-effort: delete associated image from storage
    const imageUrl: string | undefined = groupData?.imageUrl;
    if (imageUrl) {
      try {
        // extract the object path from a Firebase download URL
        const match = imageUrl.match(/\/o\/([^?]+)/);
        const path = match ? decodeURIComponent(match[1]) : null;
        if (path) {
          // normalize to a Bucket regardless of what adminStorage is
          const bucket =
            (adminStorage as any).file // passed a Bucket
              ? (adminStorage as any)
              : (adminStorage as any).bucket(); // passed a Storage

          await bucket.file(path).delete();
        }
      } catch (storageErr) {
        console.warn(`[deleteGroup] ⚠️ Failed to delete image:`, storageErr);
      }
    }

    // Delete logs subcollection
    const logsSnapshot = await groupRef.collection('logs').get();
    const batch = adminDb.batch();
    logsSnapshot.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();

    // Delete the group document
    await groupRef.delete();

    return { success: true };
  } catch (error) {
    console.error(`[deleteGroup] ❌ Failed to delete group ${groupId}:`, error);
    return { success: false, message: 'Failed to delete group.' };
  }
}
