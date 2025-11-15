// src/types/common.ts

/** Firestore-like timestamp that’s safe to reference on the client */
export type FirestoreDateLike =
  | { toDate(): Date }   // Firestore Timestamp (duck-typed)
  | Date
  | string
  | null
  | undefined;

/** Alias used across the app for optional time fields */
export type MaybeTime = FirestoreDateLike;

/** Type guard: looks like a Firestore Timestamp (has .toDate()) */
export function isFirestoreTimestamp(v: unknown): v is { toDate(): Date } {
  return !!v && typeof (v as any).toDate === 'function';
}

/** Convert MaybeTime → Date (or null if invalid) */
export function asDate(v: MaybeTime): Date | null {
  if (!v) return null;
  if (v instanceof Date) return isNaN(+v) ? null : v;
  if (typeof v === 'string') {
    const d = new Date(v);
    return isNaN(+d) ? null : d;
  }
  if (isFirestoreTimestamp(v)) {
    try { return v.toDate(); } catch { return null; }
  }
  return null;
}

/** Convert MaybeTime → ISO string (or null) */
export function toIsoString(v: MaybeTime): string | null {
  const d = asDate(v);
  return d ? d.toISOString() : null;
}

/** Branded URL string for stronger typing in a few places */
export type UrlString = string & { __brand: 'UrlString' };

/** Predicate: is the string an http(s) URL (adds https:// if missing for the check) */
export function isUrl(value: string | null | undefined): value is UrlString {
  if (!value) return false;
  try {
    const s = /^[a-z]+:\/\//i.test(value) ? value : `https://${value}`;
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Normalize to absolute http(s) URL; returns undefined for empty/invalid */
export function normalizeUrl(value?: string | null): string | undefined {
  if (!value) return undefined;
  const s = value.trim();
  if (!s) return undefined;
  const prefixed = /^[a-z]+:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(prefixed);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return undefined;
    return u.toString();
  } catch {
    return undefined;
  }
}

/** Non-empty string helper (branded) */
export type NonEmptyString = string & { __brand: 'NonEmptyString' };
export function asNonEmptyString(s?: string | null): NonEmptyString | undefined {
  if (!s) return undefined;
  const t = s.trim();
  return t ? (t as NonEmptyString) : undefined;
}

/** First non-nullish helper */
export function coalesce<T>(...vals: Array<T | null | undefined>): T | undefined {
  for (const v of vals) {
    if (v !== null && v !== undefined) return v as T;
  }
  return undefined;
}
