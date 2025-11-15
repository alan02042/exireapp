// src/lib/auth-claims.ts

/** Literal union for the primary role on the account. */
export type Role = "user" | "business" | "business-admin" | "businessVerified";

/** Canonical claims we care about across the app. */
export type Claims = {
  uid: string;

  /** Optional single role label stored as a convenience. */
  role?: Role;

  /** Optional array of roles (e.g., ['admin', 'business']). */
  roles?: string[];

  /** If the user belongs to a business entity, set this. */
  businessId?: string;

  /** Fine-grained capability switches. */
  capabilities?: {
    canPostEvents?: boolean;
    canCreateSponsoredPosts?: boolean; // ← canonical key
  };

  /** Boolean flags used in legacy or transitional flows. */
  businessAdmin?: boolean;
  businessVerified?: boolean;
};

/** Normalize unknown value into the Role union. */
export function asRole(value: unknown): Role | undefined {
  return value === "user" ||
    value === "business" ||
    value === "business-admin" ||
    value === "businessVerified"
    ? value
    : undefined;
}

/* ─────────────────────────────
 * Role / capability helpers
 * ─────────────────────────────
 */

function normRoles(claims?: Partial<Claims> | null): string[] {
  return Array.isArray(claims?.roles) ? claims!.roles! : [];
}

export function isAdmin(claims?: Partial<Claims> | null): boolean {
  return normRoles(claims).includes("admin");
}

export function isBusinessAdmin(claims?: Partial<Claims> | null): boolean {
  if (!claims) return false;
  if (claims.role === "business-admin") return true;      // explicit single role
  if (claims.businessAdmin === true) return true;         // legacy flag
  return normRoles(claims).includes("business-admin");    // array role
}

export function isBusinessVerified(claims?: Partial<Claims> | null): boolean {
  if (!claims) return false;
  if (claims.role === "businessVerified") return true;    // explicit single role
  if (claims.businessVerified === true) return true;      // legacy flag
  return normRoles(claims).includes("businessVerified");  // array role
}

export function isBusiness(claims?: Partial<Claims> | null): boolean {
  if (!claims) return false;
  if (claims.role === "business") return true;
  return normRoles(claims).includes("business");
}

/** Generic capability check (kept internal but exported if you want) */
export function hasCapability<K extends keyof NonNullable<Claims["capabilities"]>>(
  claims: Partial<Claims> | null | undefined,
  key: K
): boolean {
  return !!claims?.capabilities?.[key];
}

/** Can the account post Explore events? */
export function canPostEvents(claims?: Partial<Claims> | null): boolean {
  if (!claims) return false;

  // explicit roles that can post
  if (isBusinessAdmin(claims) || isBusinessVerified(claims)) return true;

  // capability flag (e.g., granted to a 'business' account after checks)
  if (hasCapability(claims, "canPostEvents")) return true;

  // admins can always post
  if (isAdmin(claims)) return true;

  return false;
}

/** Can mark an event as sponsored? Keep this check stricter. */
export function canCreateSponsored(claims?: Partial<Claims> | null): boolean {
  if (!claims) return false;
  if (isAdmin(claims)) return true;
  // canonical capability key
  return hasCapability(claims, "canCreateSponsoredPosts");
}

/** Resolve which businessId to bind posted events to. */
export function resolveBusinessId(
  inputBusinessId: string | null | undefined,
  claims?: Partial<Claims> | null
): string | null {
  const fromInput = (inputBusinessId ?? "").trim();
  if (fromInput) return fromInput;
  const fromClaims = (claims?.businessId ?? "").trim();
  return fromClaims || null;
}

/* ────────────────────────────────────────────────────────────────
 * Client helpers for refreshing & reading claims after approvals
 * ────────────────────────────────────────────────────────────────
 */

/**
 * Force-refresh the Firebase ID token on the client so updated
 * custom claims are visible immediately to the app.
 *
 * Safe to call from any component or mutation handler after
 * an approval flow completes.
 */
export async function refreshIdToken(force: boolean = true): Promise<void> {
  if (typeof window === "undefined") return; // no-op on server
  const { getAuth } = await import("firebase/auth");
  const auth = getAuth();
  const user = auth.currentUser;
  if (!user) return;
  await user.getIdToken(force);
  try {
    await user.reload();
  } catch {
    // ignore
  }
}

/**
 * Fetch normalized, current claims from the client SDK.
 * Returns `null` if not signed in. Forces a token refresh by default.
 */
export async function getFreshClaims(
  force: boolean = true
): Promise<Partial<Claims> | null> {
  if (typeof window === "undefined") return null;
  const { getAuth } = await import("firebase/auth");
  const auth = getAuth();
  const user = auth.currentUser;
  if (!user) return null;

  const res = await user.getIdTokenResult(force);
  const c = (res?.claims ?? {}) as any;

  const normalized: Partial<Claims> = {
    uid: user.uid,
    role: asRole(c.role),
    roles: Array.isArray(c.roles) ? (c.roles as string[]) : undefined,
    businessId: typeof c.businessId === "string" ? c.businessId : undefined,
    capabilities: typeof c.capabilities === "object" ? c.capabilities : undefined,
    businessAdmin: !!c.businessAdmin,
    businessVerified: !!c.businessVerified,
  };

  return normalized;
}
