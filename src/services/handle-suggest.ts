// src/services/handle-suggest.ts   (CLIENT-SAFE)

import {
  normalizeHandleInput,
  buildHandleBase,
  generatePersonalHandle as genPersonalFromLib,
  generateBusinessHandle as genBusinessFromLib,
} from "@/lib/handle";

/**
 * Deprecated: kept for backward compatibility in components that still import it.
 * Prefer using `normalizeHandleInput` from "@/lib/handle".
 */
export function normalizeHandleBase(input: string) {
  return normalizeHandleInput(input);
}

/** Returns "@acme-outdoors" or "@john.doe" for preview only. */
export function suggestHandle(params: {
  isBusiness: boolean;
  firstName: string;       // Company name when isBusiness = true
  lastName?: string | null;
}) {
  if (params.isBusiness) {
    const base = normalizeHandleInput(params.firstName) || "business";
    return "@" + base;
  }
  const base = buildHandleBase(params.firstName, params.lastName ?? "");
  return "@" + base;
}

/** Convenience exports for places that want explicit generators. */
export const generatePersonalHandle = genPersonalFromLib;
export const generateBusinessHandle = genBusinessFromLib;
