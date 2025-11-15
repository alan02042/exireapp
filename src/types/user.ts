// src/types/user.ts

/**
 * Prefer to treat `role` as a coarse UI label (authorization uses claims/rules).
 * In practice we set `role` to 'user' or 'business' on profile creation.
 * The legacy literals 'business-admin' and 'businessVerified' remain here
 * for compatibility with older UI code that may have used them as roles.
 */
export type Role = 'user' | 'business' | 'business-admin' | 'businessVerified';

/** Cross-runtime Firestore time types (admin/client/serialized) */
export type FirestoreTimestamp =
  | import('firebase-admin/firestore').Timestamp
  | import('firebase/firestore').Timestamp;

/** Plain “seconds/nanos” shape seen in some serializers */
export type FireTimestamp = { seconds: number; nanoseconds: number };

/** Underscored variant used by some JSON dumps */
export type SerializedTimestamp = { _seconds: number; _nanoseconds: number };

export type MaybeTime =
  | Date
  | FirestoreTimestamp
  | FireTimestamp
  | SerializedTimestamp
  | { toDate: () => Date }
  | string
  | null;

export interface SocialLinks {
  instagram: string | null;
  facebook: string | null;
  x: string | null;        // Twitter (X)
  linkedin: string | null;
  youtube?: string | null; // optional; supported by validator
  tiktok?: string | null;  // optional; supported by validator
}

/**
 * NOTE ON NULLABLE FIELDS
 * Many fields are nullable because we intentionally distinguish
 * between "not provided" (null) vs "empty string".
 */
export interface UserProfile {
  /** Canonical document id: /users/{id}. Prefer uid === id but we support legacy. */
  id: string;

  /** Firebase Auth UID (kept for legacy / querying by uid). */
  uid?: string;

  /** @handle (unique, stored WITHOUT '@') */
  handle: string;

  /** Display name */
  name: string;

  /** Optional email echo (Auth is source of truth) */
  email?: string;

  /** Avatar URLs (keep both for legacy readers) */
  avatarUrl: string | null;
  photoURL: string | null;

  bio: string | null;

  /** Tags/interests the user selected (empty array when unset). */
  interests: string[];

  /** Location breakdown */
  location: string | null;
  city: string | null;
  state: string | null;
  country: string | null;

  /** YYYY-MM-DD (preferred) */
  dateOfBirth: string | null;

  isProfileComplete?: boolean;

  /** Walls UX (empty arrays when unset) */
  pinnedWallSlugs: string[];
  followedWallSlugs: string[];

  /** Social graph / groups (empty arrays when unset) */
  blockedUserIds: string[];
  friendIds: string[];
  outgoingFriendRequests: string[];
  incomingFriendRequests: string[];
  joinedGroupIds: string[];

  /** Businesses the user follows */
  followingBusinessIds?: string[];

  /** Social links container */
  socialLinks: SocialLinks;

  /** Timestamps (accept multiple runtime shapes) */
  createdAt?: MaybeTime;
  updatedAt?: MaybeTime;

  /** UI role label */
  role?: Role | null;

  /** Mirrors business intent in UI; claims/rules govern authz */
  isBusiness: boolean;

  /** Legacy UI flags (custom claims are the source of truth) */
  businessAdmin?: boolean | null;
  businessVerified?: boolean | null;

  /** Convenience alias for UI; mirrors businessVerified */
  isVerifiedBusiness?: boolean;

  /** Profile name fields (nullable by design) */
  firstName: string | null;
  lastName: string | null;

  /** Optional business display name */
  companyName: string | null;

  /** Claim sync metadata (optional; written by server when claims change) */
  claimsVersion?: number;
  lastClaimsUpdatedAt?: MaybeTime;

  // New counters used by profile screens
  followersCount?: number;   // e.g., follow-service
  reachCount?: number;       // your “reach” metric
  communityCount?: number;   // your “community” metric
  memoriesCount?: number;    // posts/photos count shown in “Memories”
}

/** Firebase client user type */
export type FirebaseUser = import('firebase/auth').User;

/** Minimal user-like shape for helpers */
export type UserLike = Pick<UserProfile, 'id' | 'uid'>;

/**
 * Safely obtain a user id for document paths.
 * Prefers `id` (doc id), falls back to `uid`. Throws if neither present to avoid silent bugs.
 */
export function userIdOf(u: UserLike): string {
  if (u.id) return u.id;
  if (u.uid) return u.uid;
  throw new Error('userIdOf: neither id nor uid is present on UserLike');
}

/**
 * Optional helper type for update payloads when using dot-paths,
 * e.g., { "socialLinks.instagram": "https://..." }.
 * Use when a function accepts partial updates merged via set({merge:true}) or update().
 */
export type UserProfileUpdate = Partial<UserProfile> & Record<string, any>;

/* ──────────────────────────────────────────────────────────────
   Convenience “view” types used by some API responses
   (public vs. owner fields). Keeps your route typings DRY.
   ────────────────────────────────────────────────────────────── */

export type PublicUserProfile = Pick<
  UserProfile,
  | 'id'
  | 'handle'
  | 'name'
  | 'avatarUrl'
  | 'photoURL'
  | 'city'
  | 'state'
  | 'country'
  | 'socialLinks'
  | 'createdAt'
  | 'updatedAt'
>;

export type OwnerOnlyFields = Pick<
  UserProfile,
  | 'uid'
  | 'email'
  | 'dateOfBirth'
  | 'pinnedWallSlugs'
  | 'followedWallSlugs'
>;

export type OwnerUserProfile = PublicUserProfile & OwnerOnlyFields;

/* ──────────────────────────────────────────────────────────────
   Runtime guards & normalizers (optional, but handy)
   ────────────────────────────────────────────────────────────── */

/** Narrower for unsafe JSON → string[] */
export function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

/** Coerce unknown into a string[] (drops non-strings) */
export function coerceStringArray(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string');
  return [];
}

/**
 * Best-effort normalizer that fills required arrays and nullable strings,
 * so downstream code can rely on `UserProfile` without extra guards.
 * No I/O or side effects—safe to use in SSR and API routes.
 */
export function normalizeUserProfile(raw: any): UserProfile {
  const nullable = (x: any) => (typeof x === 'string' ? x : x == null ? null : String(x));
  const nullableStr = (x: any) => (typeof x === 'string' ? x : null);

   // strip accidental leading '@' so stored handle stays canonical
  const cleanHandle = (v: any) => {
    const s = typeof v === 'string' ? v.trim() : '';
    return s.startsWith('@') ? s.slice(1) : s;
  };

  const social: SocialLinks = {
    instagram: nullableStr(raw?.socialLinks?.instagram),
    facebook: nullableStr(raw?.socialLinks?.facebook),
    x: nullableStr(raw?.socialLinks?.x),
    linkedin: nullableStr(raw?.socialLinks?.linkedin),
    youtube: raw?.socialLinks?.youtube ?? null,
    tiktok: raw?.socialLinks?.tiktok ?? null,
  };

  return {
    id: String(raw?.id ?? raw?.uid ?? ''),
    uid: typeof raw?.uid === 'string' ? raw.uid : undefined,

    handle: cleanHandle(raw?.handle ?? ''),
    name: String(raw?.name ?? ''),

    email: typeof raw?.email === 'string' ? raw.email : undefined,

    avatarUrl: nullableStr(raw?.avatarUrl ?? raw?.photoURL),
    photoURL: nullableStr(raw?.photoURL ?? raw?.avatarUrl),

    bio: nullableStr(raw?.bio),

    interests: coerceStringArray(raw?.interests),

    location: nullableStr(raw?.location),
    city: nullableStr(raw?.city),
    state: nullableStr(raw?.state),
    country: nullableStr(raw?.country),

    dateOfBirth: nullableStr(raw?.dateOfBirth),

    isProfileComplete: raw?.isProfileComplete === true ? true : undefined,

    pinnedWallSlugs: coerceStringArray(raw?.pinnedWallSlugs),
    followedWallSlugs: coerceStringArray(raw?.followedWallSlugs),

    blockedUserIds: coerceStringArray(raw?.blockedUserIds),
    friendIds: coerceStringArray(raw?.friendIds),
    outgoingFriendRequests: coerceStringArray(raw?.outgoingFriendRequests),
    incomingFriendRequests: coerceStringArray(raw?.incomingFriendRequests),
    joinedGroupIds: coerceStringArray(raw?.joinedGroupIds),

    followingBusinessIds: isStringArray(raw?.followingBusinessIds)
      ? raw.followingBusinessIds
      : undefined,

    socialLinks: social,

    createdAt: raw?.createdAt ?? null,
    updatedAt: raw?.updatedAt ?? null,

    role: typeof raw?.role === 'string' ? (raw.role as Role) : null,

    isBusiness: !!raw?.isBusiness,

    businessAdmin: typeof raw?.businessAdmin === 'boolean' ? raw.businessAdmin : null,
    businessVerified: typeof raw?.businessVerified === 'boolean' ? raw.businessVerified : null,

    firstName: nullableStr(raw?.firstName),
    lastName: nullableStr(raw?.lastName),

    companyName: nullableStr(raw?.companyName),

    claimsVersion: typeof raw?.claimsVersion === 'number' ? raw.claimsVersion : undefined,
    lastClaimsUpdatedAt: raw?.lastClaimsUpdatedAt ?? null,
  };
}
