// src/lib/dates.ts
import { formatDistanceToNowStrict } from "date-fns";

/** Accepts Firestore Timestamp, millis, ISO string, Date, or null/undefined. */
export function toDate(v: unknown): Date | null {
  // Firestore Timestamp (duck-typed: has seconds)
  if (v && typeof v === "object" && "seconds" in (v as any)) {
    const ts = v as { seconds: number };
    return new Date(ts.seconds * 1000);
  }
  if (typeof v === "number") return new Date(v); // millis
  if (typeof v === "string") {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (v instanceof Date) return v;
  return null;
}

export function timeAgo(v: unknown): string {
  const d = toDate(v);
  if (!d) return "—";
  return formatDistanceToNowStrict(d, { addSuffix: true });
}
