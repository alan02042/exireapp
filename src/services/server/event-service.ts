// src/services/server/event-service.ts
import 'server-only';
import { adminDb } from '@/lib/firebase-admin';
import type { Event } from '@/types/event';

const EVENTS_COLLECTION = 'events';

/* -------------------------------------------------------------------------- */
/* Admin/server-side fetcher (use in Server Components or API routes)         */
/* -------------------------------------------------------------------------- */
export async function getEvents(filters?: { state?: string; city?: string }): Promise<Event[]> {
  try {
    let q: FirebaseFirestore.Query<FirebaseFirestore.DocumentData> =
      adminDb.collection(EVENTS_COLLECTION);

    if (filters?.state) q = q.where('state', '==', filters.state);
    if (filters?.city) q = q.where('city', '==', filters.city);

    const snapshot = await q.get();
    if (snapshot.empty) return [];

    return snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() } as Event));
  } catch (error) {
    console.error('Error fetching events:', error);
    return [];
  }
}

/* -------------------------------------------------------------------------- */
/* Server-side: List saved entries for a user (for SSR/admin)                 */
/* -------------------------------------------------------------------------- */
export type SavedEntry = {
  id: string;            // doc id (usually the eventId)
  eventId: string;
  savedAt?: string | null;
  snapshot?: Record<string, any> | null;
};

export async function listSavedEvents(uid: string): Promise<SavedEntry[]> {
  try {
    if (!uid) return [];
    const col = adminDb.collection('users').doc(uid).collection('savedExploreEvents');
    const snap = await col.orderBy('savedAt', 'desc').get();
    return snap.docs.map((d) => {
      const data = d.data() || {};
      return {
        id: d.id,
        eventId: String(data.eventId || d.id),
        savedAt: data.savedAt?.toDate?.()?.toISOString?.() ?? data.savedAt ?? null,
        snapshot: data.snapshot ?? null,
      };
    });
  } catch (e) {
    console.error('listSavedEvents error', e);
    return [];
  }
}
