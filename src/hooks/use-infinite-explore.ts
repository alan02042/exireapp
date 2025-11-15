// src/hooks/use-infinite-explore.ts
'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Event } from '@/types/event';
import {
  fetchExplore,
  type FetchExploreParams,
  type FetchExploreResult,
} from '@/services/event-service';

export type UseInfiniteExploreParams = {
  state: string;
  freePaid?: 'free' | 'paid';
  category?: string;
  date?: string;
  city?: string;
  limit?: number; // default 20 (server caps at 50)
  /** If false, you control the first load by calling loadMore() */
  auto?: boolean;
};

export type UseInfiniteExplore = {
  items: Event[];
  isLoading: boolean;
  hasMore: boolean;
  error: string | null;
  loadMore: () => Promise<void>;
  /** Clears items and refetches first page with current filters */
  reset: () => Promise<void>;
};

const ENABLE_SIGNAL = true; // set to true when fetchExplore supports AbortSignal

export function useInfiniteExplore(params: UseInfiniteExploreParams): UseInfiniteExplore {
  const {
    state,
    freePaid,
    category,
    date,
    city,
    limit = 20,
    auto = true,
  } = params;

  const [items, setItems] = useState<Event[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const nextCursorRef = useRef<string | undefined>(undefined);
  const inflightRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const seenIdsRef = useRef<Set<string>>(new Set());

  // A stable key that represents the current filter set; used to ignore stale responses.
  const queryKey = useMemo(
    () => JSON.stringify({ state, freePaid, category, date, city, limit }),
    [state, freePaid, category, date, city, limit]
  );
  const queryKeyRef = useRef(queryKey);
  useEffect(() => { queryKeyRef.current = queryKey; }, [queryKey]);

  const makeQuery = useCallback(
    (cursor?: string) =>
      ({
        state,
        freePaid,
        category,
        date,
        city,
        limit,
        cursor,
      } as FetchExploreParams),
    [state, freePaid, category, date, city, limit]
  );

  const doFetch = useCallback(
    async (cursor?: string): Promise<FetchExploreResult> => {
      // cancel any in-flight request
      if (inflightRef.current) {
        inflightRef.current.abort();
        inflightRef.current = null;
      }
      const ac = new AbortController();
      inflightRef.current = ac;

      const search = makeQuery(cursor);

      try {
        // Prefer passing signal through to the service (best performance)
        const res = ENABLE_SIGNAL
          ? await fetchExplore(search, { signal: ac.signal } as any)
          : await fetchExplore(search);

        if (ac.signal.aborted) return { success: false, message: 'aborted' };
        return res;
      } catch (err: any) {
        // Treat AbortError as a silent cancel
        if (err?.name === 'AbortError') {
          return { success: false, message: 'aborted' };
        }
        throw err;
      } finally {
        // Only clear if this controller is still the active one
        if (inflightRef.current === ac) {
          inflightRef.current = null;
        }
      }
    },
    [makeQuery]
  );

  const loadMore = useCallback(async () => {
    if (isLoading || !hasMore) return;

    if (!state) {
      setError('State is required');
      setHasMore(false);
      return;
    }

    setIsLoading(true);
    setError(null);

    const localKeyAtStart = queryKeyRef.current;
    const result = await doFetch(nextCursorRef.current);

    // Ignore if unmounted or filters changed mid-flight
    if (!mountedRef.current || localKeyAtStart !== queryKeyRef.current) {
      return;
    }

    if (!result.success) {
      // Ignore aborted silently
      if (result.message === 'aborted') {
        setIsLoading(false);
        return;
      }
      setIsLoading(false);
      setError(result.message || 'Failed to load explore feed.');
      return;
    }

    const incoming = result.items || [];
    const seen = seenIdsRef.current;
    const deduped: Event[] = [];
    for (const e of incoming) {
      const id = e?.id;
      if (!id) continue;
      if (!seen.has(id)) {
        seen.add(id);
        deduped.push(e);
      }
    }

    setItems(prev => (prev.length ? [...prev, ...deduped] : deduped));
    nextCursorRef.current = result.nextCursor || undefined;
    setHasMore(Boolean(result.nextCursor));
    setIsLoading(false);
  }, [doFetch, hasMore, isLoading, state]);

  const reset = useCallback(async () => {
    // cancel ongoing
    if (inflightRef.current) {
      inflightRef.current.abort();
      inflightRef.current = null;
    }
    // reset state
    setItems([]);
    setHasMore(true);
    setIsLoading(false);
    setError(null);
    nextCursorRef.current = undefined;
    seenIdsRef.current = new Set();

    if (auto && state) {
      await loadMore();
    } else if (!state) {
      setHasMore(false);
    }
  }, [auto, loadMore, state]);

  // Reset whenever core filters change
  useEffect(() => {
    mountedRef.current = true;
    void reset();
    return () => {
      mountedRef.current = false;
      if (inflightRef.current) {
        inflightRef.current.abort();
        inflightRef.current = null;
      }
    };
    // We're intentionally tying reset to the filter props only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, freePaid, category, date, city, limit, auto]);

  return useMemo(
    () => ({
      items,
      isLoading,
      hasMore,
      error,
      loadMore,
      reset,
    }),
    [items, isLoading, hasMore, error, loadMore, reset]
  );
}
