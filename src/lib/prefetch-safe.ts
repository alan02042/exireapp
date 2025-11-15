// src/lib/prefetch-safe.ts
let prefetched = new Set<string>();

function canPrefetch() {
  // Don’t prefetch on Data Saver or slow connections
  const nc = (navigator as any).connection;
  const save = nc?.saveData === true;
  const slow = typeof nc?.effectiveType === 'string' && !/^(4g|wifi)$/i.test(nc.effectiveType);
  return !save && !slow;
}

export function prefetchSafe(router: { prefetch: (p: string) => any }, path: string, delayMs = 1500) {
  if (!path || prefetched.has(path)) return;
  if (!canPrefetch()) return;

  const run = () => {
    try {
      router.prefetch(path);
      prefetched.add(path);
    } catch {}
  };

  // Prefer idle; fall back to a small delay
  // @ts-ignore
  if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
    // @ts-ignore
    requestIdleCallback(run, { timeout: delayMs });
  } else {
    setTimeout(run, delayMs);
  }
}
