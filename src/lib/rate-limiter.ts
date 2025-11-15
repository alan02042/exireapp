// src/lib/rate-limiter.ts
import { LRUCache } from 'lru-cache';

type RateLimiterOptions = {
  /** Max distinct tokens kept in memory at once (memory cap) */
  uniqueTokenPerInterval: number;
  /** Window length in milliseconds */
  interval: number;
};

export default function rateLimiter(options: RateLimiterOptions) {
  const tokenCache = new LRUCache<string, { count: number }>({
    max: options.uniqueTokenPerInterval,
    ttl: options.interval,
    // keep a fixed window: don't refresh TTL on get/set after the first insert
    updateAgeOnGet: false,
    updateAgeOnHas: false,
  });

  return {
    /**
     * Throws if the token exceeded `limit` requests within the current window.
     * Allows up to and including `limit` requests per interval.
     */
    check(limit: number, token: string): Promise<void> {
      return new Promise<void>((resolve, reject) => {
        let entry = tokenCache.get(token);
        if (!entry) {
          entry = { count: 0 };
          tokenCache.set(token, entry); // starts the window TTL
        }

        entry.count += 1;

        // Allow exactly `limit` hits; reject on the (limit + 1)th
        if (entry.count > limit) {
          reject(new Error('Rate limit exceeded.'));
        } else {
          resolve();
        }
      });
    },
  };
}
