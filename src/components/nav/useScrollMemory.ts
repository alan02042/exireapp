// src/components/nav/useScrollMemory.ts
'use client';

import { useEffect } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

/**
 * Keeps a per-route scroll position map in memory.
 * Keyed by pathname + search (or a custom key).
 */
const positions = new Map<string, number>();

export function useScrollMemory(customKey?: string) {
  const pathname = usePathname();
  const search = useSearchParams();
  const key = customKey ?? (pathname + (search?.toString() ? `?${search}` : ''));

  // Save position when leaving/unmounting (and on pagehide/beforeunload)
  useEffect(() => {
    const save = () => positions.set(key, window.scrollY);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') save();
    };

    window.addEventListener('pagehide', save);
    window.addEventListener('beforeunload', save);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.removeEventListener('pagehide', save);
      window.removeEventListener('beforeunload', save);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      save(); // also save on unmount
    };
  }, [key]);

  // Restore position after paint to avoid layout jitter
  useEffect(() => {
    const y = positions.get(key) ?? 0;
    const raf = requestAnimationFrame(() => {
      window.scrollTo({ top: y, behavior: 'auto' });
    });
    return () => cancelAnimationFrame(raf);
  }, [key]);
}

/**
 * Tiny client component for server pages:
 * <ScrollMemory /> at the top of Feed/Walls pages.
 */
export function ScrollMemory({ keyOverride }: { keyOverride?: string }) {
  useScrollMemory(keyOverride);
  return null;
}
