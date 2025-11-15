// src/lib/handle.ts

/**
 * Allowed characters & length constraints for stored handles (no @).
 * We display with @ in the UI but store handles without it.
 */
export const HANDLE_REGEX = /^[a-z0-9._-]{3,30}$/i;

/**
 * Normalize a freeform string into a *handle-safe* segment:
 * - strip leading @
 * - trim spaces
 * - lowercase
 * - remove diacritics (NFKD)
 * - replace whitespace with '-'
 * - drop any disallowed chars
 * - collapse consecutive separators to a single '-'
 * - clamp length to 30
 */
export function normalizeHandleInput(input: string): string {
  const raw = String(input || "")
    .replace(/^@+/, "")
    .trim()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, ""); // strip diacritics

  return raw
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9._-]/g, "")
    .replace(/[._-]{2,}/g, "-")
    .replace(/^[-._]+|[-._]+$/g, "") // trim edge separators
    .slice(0, 30);
}

/**
 * Default base suggestion for personal accounts: "first.last"
 * (still passed through normalizeHandleInput for safety).
 */
export function buildHandleBase(first: string, last: string): string {
  const f = normalizeHandleInput(first);
  const l = normalizeHandleInput(last);
  const base = [f, l].filter(Boolean).join(".");
  return base || "user";
}

/**
 * Convenience: generate a *display* handle suggestion for personal users.
 * Returns with a leading '@' for UI preview (storage should strip it).
 */
export function generatePersonalHandle(first: string, last: string): string {
  const base = buildHandleBase(first, last);
  return `@${base}`;
}

/**
 * Convenience: generate a *display* handle suggestion for business users.
 * Returns with a leading '@' for UI preview (storage should strip it).
 */
export function generateBusinessHandle(companyName: string): string {
  const base = normalizeHandleInput(companyName) || "business";
  return `@${base}`;
}

/**
 * Low-level helpers used by server code to create a base from names.
 * (Kept here so client/server share identical normalization rules.)
 */
export function toHandleBaseFromName(s: string): string {
  return normalizeHandleInput(s) || "user";
}

export function toHandleBaseFromFirstLast(first?: string | null, last?: string | null): string {
  return buildHandleBase(first || "", last || "");
}
