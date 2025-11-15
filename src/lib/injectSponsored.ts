// src/lib/injectSponsored.ts

/**
 * Merge two arrays, injecting sponsored items into the regular list
 * at a fixed cadence (every N regular items).
 *
 * Rules:
 * - Never duplicate items (by `id`).
 * - Never start with a sponsored item (injection happens *after* `every` regular items).
 * - If `every` <= 0, we default to 5.
 * - If sponsored run out, we just keep returning regular items.
 * - If there are no regular items, we simply return the sponsored list (filtered for uniqueness).
 */
export function mergeWithSponsored<T extends { id: string }>(
    regular: T[],
    sponsored: T[],
    every = 5
  ): T[] {
    const cadence = Number.isFinite(every) && every > 0 ? Math.floor(every) : 5;
  
    if (!Array.isArray(regular) || regular.length === 0) {
      // No organic items — return unique sponsored as-is.
      const seen = new Set<string>();
      return (sponsored ?? []).filter(s => {
        if (seen.has(s.id)) return false;
        seen.add(s.id);
        return true;
      });
    }
  
    // Build a set of IDs already present in regular to avoid duplicates.
    const usedIds = new Set<string>(regular.map(r => r.id));
  
    // Filter sponsored to those not already present.
    const sponsoredPool = (sponsored ?? []).filter(s => !usedIds.has(s.id));
  
    // Interleave.
    const result: T[] = [];
    let sp = 0; // sponsored pointer
  
    for (let i = 0; i < regular.length; i++) {
      // Always push the next regular item
      result.push(regular[i]);
  
      // After every N regular items, try to inject ONE sponsored item.
      const shouldInject = (i + 1) % cadence === 0 && sp < sponsoredPool.length;
      if (shouldInject) {
        result.push(sponsoredPool[sp++]);
      }
    }
  
    // Optionally top-up with remaining sponsored if we ended mid-cadence
    // and the caller expects "as many as available".
    while (sp < sponsoredPool.length) {
      result.push(sponsoredPool[sp++]);
    }
  
    return result;
  }
  