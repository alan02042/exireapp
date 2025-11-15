//src/services/saved-service.ts
'use client';

import type { Event } from '@/types/event';

type ToggleResult = { success: boolean; saved?: boolean; message?: string };

/** Optional direct-call input for supplying your own sanitized snapshot */
export type ToggleSavedSnapshot = {
  name?: string | null;
  description?: string | null;
  imageUrl?: string | null;
  eventDate?: string | null;
  eventTime?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  venue?: string | null;
  isFree?: boolean | null;
  priceMin?: number | null;
  sponsored?: boolean;
  ticketUrl?: string | null;
  organizerHandle?: string | null;
  organizerAvatarUrl?: string | null;
};

// Use the snapshot type here (instead of Record<string, any>)
export type ToggleSavedInput = {
  id: string;
  snapshot?: ToggleSavedSnapshot;
};

// Allow snapshot fields in the builder (still permissive)
function minimalSnapshot(e: Partial<Event> & Partial<ToggleSavedSnapshot> & Record<string, any>) {
  return {
    name: e.name ?? null,
    description: e.description ?? null,
    imageUrl: e.imageUrl ?? null,
    eventDate: e.eventDate ?? (e as any).date ?? null,
    eventTime: e.eventTime ?? null,
    city: e.city ?? null,
    state: e.state ?? null,
    country: e.country ?? null,
    venue: e.venue ?? null,
    isFree: typeof e.isFree === 'boolean' ? e.isFree : null,
    priceMin: typeof e.priceMin === 'number' ? e.priceMin : null,
    sponsored: !!e.sponsored,
    ticketUrl: e.ticketUrl ?? null,
    organizerHandle: e.organizerHandle ?? null,
    organizerAvatarUrl: e.organizerAvatarUrl ?? null,
  };
}

export async function toggleSavedExplore(
  input: ({ id: string } & Partial<Event>) | ToggleSavedInput
): Promise<ToggleResult> {
  try {
    const { getAuth } = await import('firebase/auth');
    const auth = getAuth();
    const user = auth.currentUser;
    if (!user) return { success: false, message: 'Not signed in' };

    const id = input.id;
    // If a snapshot was provided explicitly, use it; otherwise derive from the event-like input.
    const snapshot =
      'snapshot' in input && input.snapshot
        ? input.snapshot
        : minimalSnapshot(input as Partial<Event> & Record<string, any>);

    const idToken = await user.getIdToken();
    const res = await fetch('/api/explore/saved/toggle', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        eventId: id,
        snapshot,
      }),
    });

    const json = await res.json();
    if (!res.ok || json?.success === false) {
      return { success: false, message: json?.message ?? 'Failed to toggle save' };
    }
    return { success: true, saved: !!json.saved };
  } catch (e: any) {
    console.error('toggleSavedExplore error', e);
    return { success: false, message: e?.message || 'Network error' };
  }
}

/** (Optional) Get a quick set of saved event IDs for the current user (client-side). */
export async function getSavedIds(): Promise<Set<string>> {
  try {
    const { getAuth } = await import('firebase/auth');
    const auth = getAuth();
    const user = auth.currentUser;
    if (!user) return new Set();

    // Using REST via callable route would require another API; for now, direct Firestore client is fine if enabled.
    const { getFirestore, collection, getDocs } = await import('firebase/firestore');
    const db = getFirestore();
    const col = collection(db, 'users', user.uid, 'savedExploreEvents');
    const snap = await getDocs(col);
    const ids = new Set<string>();
    snap.forEach((d) => ids.add(d.id));
    return ids;
  } catch {
    return new Set();
  }
}

/** (Optional) List saved docs (id + basic fields) for the current user on the client. */
export async function listSaved(): Promise<Array<{ id: string; eventId: string }>> {
  try {
    const { getAuth } = await import('firebase/auth');
    const auth = getAuth();
    const user = auth.currentUser;
    if (!user) return [];

    const { getFirestore, collection, orderBy, query, getDocs } = await import('firebase/firestore');
    const db = getFirestore();
    const q = query(
      collection(db, 'users', user.uid, 'savedExploreEvents'),
      orderBy('savedAt', 'desc')
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as any;
      return { id: d.id, eventId: data?.eventId || d.id };
    });
  } catch {
    return [];
  }
}
