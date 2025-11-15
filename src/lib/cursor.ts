// src/lib/cursor.ts
import { Timestamp } from 'firebase-admin/firestore';

/**
 * Opaque pagination cursor.
 * - createdAtMs: always present
 * - eventDate:   present when the list is ordered by eventDate (explore feed)
 * - docId:       optional tiebreaker (e.g., for comments)
 */
export type CursorShape = {
  createdAtMs: number;
  eventDate?: string;
  docId?: string;
};

/** Base64URL encode/decode helpers (opaque to clients). */
export function encodeCursor(c: CursorShape): string {
  // Only include fields that are present
  const payload: CursorShape = {
    createdAtMs: Number(c.createdAtMs),
    ...(typeof c.eventDate === 'string' ? { eventDate: c.eventDate } : {}),
    ...(typeof c.docId === 'string' ? { docId: c.docId } : {}),
  };
  return Buffer.from(JSON.stringify(payload)).toString('base64url');
}

export function decodeCursor(s: string | null | undefined): CursorShape | null {
  if (!s) return null;
  try {
    const obj = JSON.parse(Buffer.from(s, 'base64url').toString('utf8')) as any;

    // Back-compat: allow { createdAt } or { createdAtMs }
    const createdAtMs =
      typeof obj?.createdAtMs === 'number'
        ? obj.createdAtMs
        : typeof obj?.createdAt === 'number'
        ? obj.createdAt
        : 0;

    if (!createdAtMs) return null;

    // Optional fields, with back-compat { id } -> docId
    const eventDate = typeof obj?.eventDate === 'string' ? obj.eventDate : undefined;
    const docId =
      typeof obj?.docId === 'string'
        ? obj.docId
        : typeof obj?.id === 'string'
        ? obj.id
        : undefined;

    const out: CursorShape = { createdAtMs };
    if (eventDate) out.eventDate = eventDate;
    if (docId) out.docId = docId;
    return out;
  } catch {
    return null;
  }
}

/** Normalize various Firestore/serialized timestamp shapes to millis. */
export function toMillis(createdAt: any): number {
  if (!createdAt) return 0;

  // Firestore Timestamp (web/admin)
  if (
    typeof createdAt?.seconds === 'number' &&
    typeof createdAt?.nanoseconds === 'number'
  ) {
    return createdAt.seconds * 1000 + Math.floor(createdAt.nanoseconds / 1e6);
  }

  // Serialized Timestamp {_seconds, _nanoseconds}
  if (
    typeof createdAt?._seconds === 'number' &&
    typeof createdAt?._nanoseconds === 'number'
  ) {
    return createdAt._seconds * 1000 + Math.floor(createdAt._nanoseconds / 1e6);
  }

  // JS Date
  if (createdAt instanceof Date) return createdAt.getTime();

  // ISO string
  if (typeof createdAt === 'string') {
    const t = Date.parse(createdAt);
    return Number.isNaN(t) ? 0 : t;
  }

  return 0;
}

/**
 * Build a cursor from an event-like object that carries `eventDate` and `createdAt`.
 * Safe to call with raw Firestore doc data or your typed Event.
 */
export function makeCursorFromEvent(e: { eventDate?: string; createdAt?: any }): CursorShape | null {
  if (!e) return null;
  const createdAtMs = toMillis(e.createdAt);
  if (!createdAtMs) return null;
  const out: CursorShape = { createdAtMs };
  if (typeof e.eventDate === 'string') out.eventDate = e.eventDate;
  return out;
}

/**
 * Convenience: compute Firestore startAfter args for a query ordered by
 *   .orderBy('eventDate','desc').orderBy('createdAt','desc')
 * Only returns args when `eventDate` is present (explore feed case).
 */
export function startAfterArgsFromCursor(
  c: CursorShape | null
): [string, Timestamp] | null {
  if (!c || typeof c.eventDate !== 'string') return null;
  return [c.eventDate, Timestamp.fromMillis(c.createdAtMs || 0)];
}
