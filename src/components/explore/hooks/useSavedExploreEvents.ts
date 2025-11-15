//src/components/explore/hooks/useSavedExploreEvents.ts
'use client';
import { useEffect, useState, useCallback } from 'react';
import { useAuth } from '@/lib/auth';
import { getFirestore, collection, getDocs, orderBy, query, doc, deleteDoc } from 'firebase/firestore';

export type SavedRow = {
  id: string;
  display: {
    name: string;
    imageUrl?: string | null;
    eventDate?: any;
    eventTime?: string | null;
    city?: string | null;
    location?: string | null;
  };
};

export function useSavedExploreEvents() {
  const { authReady, user } = useAuth();
  const [loadingSaved, setLoading] = useState(false);
  const [savedRows, setRows] = useState<SavedRow[]>([]);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    if (!user) { setRows([]); return; }
    setLoading(true); setError(null);
    try {
      const db = getFirestore();
      const colRef = collection(db, 'users', user.uid, 'savedExploreEvents');
      const q = query(colRef, orderBy('savedAt', 'desc'));
      const snap = await getDocs(q);
      const next: SavedRow[] = snap.docs.map(d => {
        const data = d.data() as any;
        const s = data?.snapshot ?? {};
        return {
          id: d.id,
          display: {
            name: String(s?.name ?? 'Saved event'),
            imageUrl: s?.imageUrl ?? null,
            eventDate: s?.eventDate ?? s?.date ?? null,
            eventTime: s?.eventTime ?? null,
            city: s?.city ?? null,
            location: s?.location ?? null,
          }
        };
      });
      setRows(next);
    } catch (e) { setError(e); }
    finally { setLoading(false); }
  }, [user]);

  useEffect(() => { if (authReady) void load(); }, [authReady, load]);

  const handleUnsave = useCallback(async (eventId: string) => {
    if (!user) return;
    const db = getFirestore();
    await deleteDoc(doc(db, 'users', user.uid, 'savedExploreEvents', eventId));
    setRows(prev => prev.filter(r => r.id !== eventId));
  }, [user]);

  return { authReady, user, loadingSaved, savedRows, error, reloadSaved: load, handleUnsave };
}
