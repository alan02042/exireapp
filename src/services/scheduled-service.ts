// src/services/scheduled-service.ts
'use server';

import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { createNotification } from './notification-service';

function toDateSafe(raw: any): Date | null {
  if (!raw) return null;
  if (typeof raw?.toDate === 'function') return raw.toDate(); // Firestore Timestamp
  if (raw instanceof Date) return raw;
  if (typeof raw?.seconds === 'number') {
    return new Date(raw.seconds * 1000);
  }
  try {
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d;
  } catch {
    return null;
  }
}

export async function sendEventReminders() {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  console.log('Running scheduled job: sendEventReminders');

  const now = Timestamp.now();
  const oneDayFromNow = new Timestamp(now.seconds + 24 * 60 * 60, now.nanoseconds);

  const eventsRef = adminDb.collection('groups');
  const q = eventsRef
    .where('isRecurring', '==', false)
    .where('eventDate', '>=', now)
    .where('eventDate', '<=', oneDayFromNow);

  const querySnapshot = await q.get();

  if (querySnapshot.empty) {
    console.log('No events happening within the next 24 hours.');
    return;
  }

  await Promise.all(
    querySnapshot.docs.map(async (doc) => {
      const event = doc.data() as any;
      const groupType = event.groupType as 'venture' | 'squad' | undefined;

      const targetUrl =
        groupType === 'squad'
          ? `/squads/${doc.id}`
          : groupType === 'venture'
          ? `/ventures/${doc.id}`
          : `/groups/${doc.id}`;

      const eventDate = toDateSafe(event.eventDate);
      const whenStr = eventDate ? eventDate.toLocaleString() : 'soon';

      console.log(`Sending reminder for event: ${event.name} (${doc.id})`);

      await createNotification({
        recipientId: String(event.organizerId),
        type: 'event_reminder',
        actorId: 'system',
        actor: {
          uid: 'system',
          name: 'Exire',
          handle: 'exire',
          avatarUrl: null,
          photoURL: null,
        },
        eventId: String(doc.id),
        title: `Reminder: "${event.name}" is happening soon`,
        body: `Starts ${whenStr}`,
        targetUrl,
      });
    })
  );
}
