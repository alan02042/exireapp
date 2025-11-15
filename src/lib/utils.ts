// src/lib/utils.ts
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { UserProfile } from "@/types/user";

export function cn(...inputs: ClassValue[]) {
  // Support objects/arrays and merge Tailwind classes safely
  return twMerge(clsx(...inputs));
}

/* ──────────────────────────────────────────────────────────────
 * Profile utils
 * ────────────────────────────────────────────────────────────── */

/** Simple YYYY-MM-DD checker (no heavy timezone math). */
function isValidYyyyMmDd(s: unknown): boolean {
  if (typeof s !== "string") return false;
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  // Basic date construction sanity check
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return false;
  // Reject clearly future dates
  const today = new Date();
  if (dt.getTime() > today.getTime()) return false;
  return true;
}

const hasText = (v?: string | null) => typeof v === "string" && v.trim().length > 0;

/**
 * Determines whether a user profile is considered "complete."
 * Required today: dateOfBirth (YYYY-MM-DD), city, state, country.
 * If your server has set `isProfileComplete === true`, we honor that first.
 */
export function isProfileComplete(profile: UserProfile | null | undefined): boolean {
  if (!profile) return false;

  // If the server marked it complete, trust that.
  if (profile.isProfileComplete === true) return true;

  // Accept both `dateOfBirth` and legacy `dob`
  const dob = (profile as any).dateOfBirth ?? (profile as any).dob ?? null;

  return Boolean(
    isValidYyyyMmDd(dob) &&
    hasText(profile.city) &&
    hasText(profile.state) &&
    hasText(profile.country)
  );
}
