// src/types/business-application.ts

/** ─────────────────────────────────────────────────────────
 * Social links (shared)
 * ─────────────────────────────────────────────────────────*/
export type SocialType =
  | 'google'
  | 'facebook'
  | 'instagram'
  | 'linkedin'
  | 'tiktok'
  | 'youtube'
  | 'x';

export interface SocialLink {
  type: SocialType;
  url: string; // normalized absolute URL
}

/** ─────────────────────────────────────────────────────────
 * Status / risk enums
 * ─────────────────────────────────────────────────────────*/
export type BusinessApplicationStatus =
  // Core states used by the new flow:
  | 'pending'
  | 'under_review'      // ← new (manual review in progress / escalated)
  | 'auto_approved'
  | 'approved'
  // Legacy/older states kept for back-compat:
  | 'rejected'          // legacy name
  | 'needs_info';       // legacy manual state

export type BusinessApplicationRisk = 'low' | 'medium' | 'high';

/** Optional detail for showing which checks contributed to the score. */
export type ApplicationCheck = {
  key: string;    // e.g., "email_custom_domain"
  passed: boolean;
  weight: number; // contributes to score
};

/**
 * Timestamp-like shape used in app code.
 * We avoid importing Admin SDK types on the client.
 */
export type FirestoreDateLike =
  | import('firebase/firestore').Timestamp
  | Date
  | string
  | null
  | undefined;

/** ─────────────────────────────────────────────────────────
 * Canonical application document
 * Doc id equals the applicant's uid: /business_applications/{uid}
 * ─────────────────────────────────────────────────────────*/
export interface BusinessApplication {
  /** == Firestore doc id (same as userId) */
  id: string;

  /** Applicant (Firebase user) */
  userId: string;

  /** Person filling the form (legacy) */
  applicantName: string | null;

  /** ─ Identity / contact ─ */
  // NEW canonical names (preferred going forward)
  legalName?: string;                 // e.g., "Acme Outdoors LLC"
  websiteUrl?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;

  // LEGACY aliases (kept optional for back-compat)
  businessName?: string;              // prefer legalName
  website?: string | null;            // prefer websiteUrl
  email?: string | null;              // prefer contactEmail
  phone?: string | null;              // prefer contactPhone
  address?: string | null;

  /** Optional links that help verification (legacy) */
  proofUrl?: string | null;

  /** Social proof links */
  socials: SocialLink[];

  /** Narrative / context */
  additionalNotes?: string | null;    // legacy
  description?: string | null;        // new (wizard combines notes+proof)

  /** Marketing intent (new) */
  helpIntent?: 'promote_now' | 'promote_future';

  /** Client/server risk evaluation */
  riskLevel?: BusinessApplicationRisk;

  /** Auto-checks and composite score (0..100) */
  score?: number;
  checks?: ApplicationCheck[];

  /** Lifecycle */
  status: BusinessApplicationStatus;       // pending | under_review | auto_approved | approved | rejected(needs_info legacy)
  reviewerId?: string | null;
  reviewNotes?: string | null;
  decisionSource?: 'auto' | 'manual' | null;
  approvedAt?: FirestoreDateLike;

  /** Manual escalation (user tapped “Email now”) */
  manuallyEscalated?: boolean;

  /** Resubmission cooldown */
  cooldownUntil?: FirestoreDateLike;       // new canonical
  resubmitAfter?: FirestoreDateLike;       // legacy alias

  /** System timestamps */
  createdAt?: FirestoreDateLike;
  updatedAt?: FirestoreDateLike;

  /** Optional decision container used by scorer or review flows (legacy) */
  applicationDecision?: {
    status?: BusinessApplicationStatus | 'pending';
    reason?: string | null;
    decidedAt?: FirestoreDateLike;
    resubmitAfter?: FirestoreDateLike;
  };
}

/** ─────────────────────────────────────────────────────────
 * Approved business entity (after application is accepted)
 * Stored at /businesses/{businessId}
 * ─────────────────────────────────────────────────────────*/
export interface BusinessProfile {
  id: string;              // businessId (could be uid in 1:1 model)
  ownerUid: string;        // first/primary admin

  handle: string;          // bare (no "@")
  name: string;            // display name (brand)

  avatarUrl?: string | null;
  bannerUrl?: string | null;

  description?: string | null;
  websiteUrl?: string | null;
  socials?: SocialLink[];

  // Location (optional)
  city?: string | null;
  state?: string | null;
  country?: string | null;

  // Verification & capabilities
  verified: boolean;       // true after approval
  capabilities?: {
    /** standardized key across the app */
    canCreateSponsoredPosts?: boolean;
  };

  createdAt?: FirestoreDateLike;
  updatedAt?: FirestoreDateLike;
}
