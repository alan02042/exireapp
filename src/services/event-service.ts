// src/services/event-service.ts
// CLIENT-ONLY helpers (no firebase-admin imports)

import type { Event } from '@/types/event';

/* -------------------------------------------------------------------------- */
/* Client-side helper: createEvent                                            */
/* -------------------------------------------------------------------------- */
/**
 * Creates a new event via the /api/events/create route.
 * Requires the caller to have a valid Firebase ID token
 * (business-admin or businessVerified).
 */
export async function createEvent(
  data: Omit<Event, 'id' | 'createdAt' | 'updatedAt' | 'likesCount' | 'commentsCount'>
): Promise<{ success: boolean; id?: string; message?: string }> {
  try {
    const { getAuth } = await import('firebase/auth');
    const auth = getAuth();
    const currentUser = auth.currentUser;
    if (!currentUser) {
      return { success: false, message: 'Not signed in' };
    }

    const idToken = await currentUser.getIdToken();

    const res = await fetch('/api/events/create', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(data),
    });

    const json = await res.json();
    if (!res.ok) {
      return { success: false, message: json.message ?? 'Failed to create event' };
    }

    return { success: true, id: json.data.id };
  } catch (err: any) {
    console.error('Error creating event:', err);
    return { success: false, message: 'Internal error' };
  }
}

/* -------------------------------------------------------------------------- */
/* Client-side helper: fetchExplore (cursor paginated + sponsored injection)  */
/* -------------------------------------------------------------------------- */

export type FetchExploreParams = {
  city?: string;
  state?: string;           // reserved (not used yet)
  freePaid?: 'free' | 'paid';
  category?: string;
  date?: string;            // reserved (not used yet)
  limit?: number;
  cursor?: string;
};

export type FetchExploreResult = {
  success: boolean;
  items?: Event[];
  nextCursor?: string | null;
  message?: string;
};


// ---- Overloads for better DX ----------------------------------------------
export function fetchExplore(params: FetchExploreParams): Promise<FetchExploreResult>;
export function fetchExplore(
  params: FetchExploreParams,
  opts: { signal?: AbortSignal }
): Promise<FetchExploreResult>;

// ---- Implementation --------------------------------------------------------
export async function fetchExplore(
  params: FetchExploreParams,
  opts?: { signal?: AbortSignal }
): Promise<FetchExploreResult> {
  const {
    city,
    state,      // not used by the API yet
    freePaid,
    category,
    date,       // not used by the API yet
    limit = 20,
    cursor,
  } = params || ({} as FetchExploreParams);

  const qp = new URLSearchParams();
  qp.set('limit', String(Math.max(1, Math.min(50, limit || 20))));
  if (cursor) qp.set('cursor', cursor);
  if (city && city.trim()) qp.set('city', city.trim());
  if (category && category.trim()) qp.set('activityType', category.trim());

  // free/paid -> isFree true/false
  if (freePaid === 'free') qp.set('isFree', 'true');
  if (freePaid === 'paid') qp.set('isFree', 'false');

  try {
    const res = await fetch(`/api/explore/events?${qp.toString()}`, {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      signal: opts?.signal,     
    });

    // Try to parse JSON even on errors so we can surface message
    const json = await res.json().catch(() => null as any);

    if (!res.ok || json?.success === false) {
      return { success: false, message: json?.message || `Failed to fetch explore feed (${res.status})` };
    }

    const items = (json?.data as Event[]) ?? [];
    const nextCursor = (json?.nextCursor as string | null) ?? null;

    return { success: true, items, nextCursor };
  } catch (e: any) {
    // If the caller aborted, treat as a benign cancel; the hook handles this
    if (e?.name === 'AbortError') {
      return { success: false, message: 'aborted' };
    }
    console.error('fetchExplore error:', e);
    return { success: false, message: e?.message || 'Network error' };
  }
}

/* -------------------------------------------------------------------------- */
/* Phase 2: Saved items (client helpers)                                      */
/* -------------------------------------------------------------------------- */

/** Minimal snapshot to store alongside a save (fallback if live event disappears). */
function minimalSnapshot(e: Partial<Event> & Record<string, any>) {
  return {
    name: e.name ?? null,
    description: e.description ?? null,
    imageUrl: e.imageUrl ?? null,
    eventDate: (e as any).eventDate ?? (e as any).date ?? null,
    eventTime: (e as any).eventTime ?? null,
    city: (e as any).city ?? null,
    state: (e as any).state ?? null,
    country: (e as any).country ?? null,
    venue: (e as any).venue ?? null,
    isFree: typeof (e as any).isFree === 'boolean' ? (e as any).isFree : null,
    priceMin: typeof (e as any).priceMin === 'number' ? (e as any).priceMin : null,
    sponsored: !!(e as any).sponsored,
    ticketUrl: (e as any).ticketUrl ?? null,
    organizerHandle: (e as any).organizerHandle ?? null,
    organizerAvatarUrl: (e as any).organizerAvatarUrl ?? null,
  };
}

/**
 * Client-side: Save an event (idempotent).
 * - Checks if the save doc exists; only calls toggle API if not saved yet.
 */
export async function saveEvent(
  event: { id: string } & Partial<Event>
): Promise<{ success: boolean; saved?: boolean; message?: string }> {
  try {
    const { getAuth } = await import('firebase/auth');
    const { getFirestore, doc, getDoc } = await import('firebase/firestore');

    const auth = getAuth();
    const user = auth.currentUser;
    if (!user) return { success: false, message: 'Not signed in' };

    const db = getFirestore();
    const savedDocRef = doc(db, 'users', user.uid, 'savedExploreEvents', event.id);
    const snap = await getDoc(savedDocRef);

    // Already saved? No-op.
    if (snap.exists()) return { success: true, saved: true };

    // Call toggle to create the save
    const idToken = await user.getIdToken();
    const res = await fetch('/api/explore/saved/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ eventId: event.id, snapshot: minimalSnapshot(event) }),
    });
    const json = await res.json();
    if (!res.ok || json?.success === false) {
      return { success: false, message: json?.message || 'Failed to save' };
    }
    // API returns { saved: true } when newly saved
    return { success: true, saved: !!json.saved };
  } catch (e: any) {
    console.error('saveEvent error', e);
    return { success: false, message: e?.message || 'Network error' };
  }
}

/**
 * Client-side: Unsave an event (idempotent).
 * - Checks if the save doc exists; only calls toggle API if currently saved.
 */
export async function unsaveEvent(
  eventId: string
): Promise<{ success: boolean; saved?: boolean; message?: string }> {
  try {
    const { getAuth } = await import('firebase/auth');
    const { getFirestore, doc, getDoc } = await import('firebase/firestore');

    const auth = getAuth();
    const user = auth.currentUser;
    if (!user) return { success: false, message: 'Not signed in' };

    const db = getFirestore();
    const savedDocRef = doc(db, 'users', user.uid, 'savedExploreEvents', eventId);
    const snap = await getDoc(savedDocRef);

    // Not saved? No-op.
    if (!snap.exists()) return { success: true, saved: false };

    const idToken = await user.getIdToken();
    const res = await fetch('/api/explore/saved/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ eventId }),
    });
    const json = await res.json();
    if (!res.ok || json?.success === false) {
      return { success: false, message: json?.message || 'Failed to unsave' };
    }
    // API returns { saved: false } when unsaved
    return { success: true, saved: !!json.saved };
  } catch (e: any) {
    console.error('unsaveEvent error', e);
    return { success: false, message: e?.message || 'Network error' };
  }
}
