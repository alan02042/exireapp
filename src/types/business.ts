// src/types/business.ts

// Reuse the existing MaybeTime type from your event types to keep time shapes consistent.
import type { MaybeTime } from '@/types/event';

/** Social link types we support across the app */
export type SocialType =
  | 'google'
  | 'facebook'
  | 'instagram'
  | 'linkedin'
  | 'tiktok'
  | 'youtube'
  | 'x';

export type SocialLink = {
  type: SocialType;
  /** Normalized absolute URL (e.g., https://...) */
  url: string;
};

/** Statuses for a business application lifecycle */
export type BusinessApplicationStatus =
  | 'pending'
  | 'under_review'
  | 'auto_approved'
  | 'approved'
  | 'denied';

/**
 * Canonical application document stored at:
 *   /business_applications/{appId or uid}
 */
export interface BusinessApplication {
  /** appId (often == uid for single-app-per-user flows) */
  id: string;
  /** applicant auth uid */
  userId: string;

  // Identity / contact
  /** e.g., "Acme Outdoors LLC" */
  legalName: string;
  /** freeform notes/context */
  description?: string | null;

  websiteUrl?: string | null;
  contactEmail: string;
  contactPhone?: string | null;

  // Location (optional)
  address?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;

  socials?: SocialLink[];

  // Marketing intent
  helpIntent: 'promote_now' | 'promote_future';

  // Scoring / risk
  score?: number;
  riskLevel?: 'low' | 'medium' | 'high';

  /**
   * When set on rejection, applicant must wait until this time before resubmitting.
   * Written by scoring or review flows.
   */
  cooldownUntil?: MaybeTime;

  // Review lifecycle
  status: BusinessApplicationStatus;
  /** uid of human reviewer (if manual) */
  reviewerId?: string | null;
  /** internal notes */
  reviewNotes?: string | null;
  /** set true when user tapped “Email now” */
  manuallyEscalated?: boolean;

  // Timestamps
  createdAt?: MaybeTime;
  updatedAt?: MaybeTime;
}

/**
 * Final approved business entity stored at:
 *   /businesses/{businessId}
 * You can use uid as the id in a 1:1 model, or a separate id if you’ll support multiple admins.
 */
export interface BusinessProfile {
  /** businessId */
  id: string;
  /** first/primary admin (creator) auth uid */
  ownerUid: string;

  /** bare (no "@") */
  handle: string;
  /** display name (brand) */
  name: string;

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
  /** true after approval */
  verified: boolean;
  capabilities?: {
    /** mirrors custom claims capability (optional convenience) */
    canPostEvents?: boolean;
    /** standardized key used across the app */
    canCreateSponsoredPosts?: boolean;
  };

  createdAt?: MaybeTime;
  updatedAt?: MaybeTime;
}

/**
 * Subcollection entry:
 *   /businesses/{businessId}/admins/{uid}
 * Matches helpers used in roles.ts (owner/admin).
 */
export type BusinessAdminRole = 'owner' | 'admin';

export interface BusinessAdminEntry {
  /** admin’s auth uid (document id) */
  id: string;
  role: BusinessAdminRole;
  addedAt?: MaybeTime;
}
