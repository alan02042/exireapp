// src/lib/formatters/profile.ts
import type { UserProfile } from '@/types/user';

export function formatCompactNumber(n?: number | null): string {
  if (typeof n !== 'number' || !isFinite(n)) return '0';
  return new Intl.NumberFormat(undefined, { notation: 'compact' }).format(n);
}

export function formatLocation(u?: Partial<UserProfile> | null): string {
  if (!u) return 'Somewhere, Earth';
  const parts = [u.city, u.state, u.country].filter(Boolean);
  return parts.length ? parts.join(', ') : (u.location ?? 'Somewhere, Earth');
}

/** Split bio by punctuation/emoji/commas into small chips (very tolerant). */
export function splitChips(bio?: string | null): string[] {
  const s = (bio || '').trim();
  if (!s) return [];
  return s
    .split(/[,|/•·\-–—]|(?:\s{2,})/g)
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 8);
}
