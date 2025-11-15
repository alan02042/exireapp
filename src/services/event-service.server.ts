// src/services/event-service.server.ts
'use server';

import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import type { Group } from '@/types/group';
import { Timestamp } from 'firebase-admin/firestore';

const GROUPS = 'groups';

export async function getUpcomingEventsForProfile(params: {
  userId: string;
  isBusiness?: boolean;
  limit?: number;
}): Promise<Group[]> {
  const { userId, isBusiness = false, limit = 8 } = params;

  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  const nowTs = Timestamp.fromDate(new Date());

  const q = isBusiness
    ? adminDb
        .collection(GROUPS)
        .where('organizerId', '==', userId)
        .where('isRecurring', '==', false)
        .where('eventDate', '>=', nowTs)
        .orderBy('eventDate', 'asc')
        .limit(limit)
    : adminDb
        .collection(GROUPS)
        .where('participantIds', 'array-contains', userId)
        .where('eventDate', '>=', nowTs)
        .orderBy('eventDate', 'asc')
        .limit(limit);

  const snap = await q.get().catch(() => null);
  if (!snap || snap.empty) return [];

  return snap.docs.map(
    (d) => ({ id: d.id, ...(d.data() as any) } as Group),
  );
}
