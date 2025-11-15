// src/types/event.ts

// Reuse the flexible timestamp types you already use in types/post.ts
export type FirestoreTimestamp =
  | import('firebase-admin/firestore').Timestamp
  | import('firebase/firestore').Timestamp;

export type FireTimestamp = { seconds: number; nanoseconds: number };
export type SerializedTimestamp = { _seconds: number; _nanoseconds: number };
export type MaybeTime =
  | Date
  | FirestoreTimestamp
  | FireTimestamp
  | SerializedTimestamp
  | { toDate: () => Date }
  | null;

/** Optional social links shown on the card (globe + socials row). */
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
  url: string;
}

/**
 * Core Event doc for /events/{eventId}
 * Maps to the Explore card requirements:
 * - FREE/PAID tag + optional priceFrom/priceMin
 * - Ticket URL button
 * - Website + social icons
 * - Business identity (avatar/handle/name)
 * - Sponsored injection
 * - Engagement counters
 *
 * Notes:
 * - UI components sometimes reference legacy/alias fields (organizer*, businessUid, priceMin).
 *   Those are included as optional aliases for compatibility while you standardize.
 */
export interface Event {
  id: string;

  // Identity / business
  /** Canonical owner/business id */
  businessId: string;                 // /businesses/{businessId}
  /** Alias: some feeds may send this instead of businessId */
  businessUid?: string | null;

  /** Legacy/alias fields used in some UIs; treat as fallbacks for businessId */
  organizerId?: string | null;
  organizerUid?: string | null;

  /** Display identity */
  businessHandle?: string;            // e.g. "companyname" (render with "@")
  businessName?: string;              // fallback display if no handle
  businessAvatarUrl?: string;         // square avatar used on the card

  /** Legacy display aliases used by some components */
  organizerHandle?: string;
  organizerAvatarUrl?: string;

  // Content
  name: string;
  description: string;

  // When & where
  /** ISO string (date only or full ISO). Use with eventTime if you store HH:mm separately. */
  eventDate: string;                  // e.g. "2025-12-31" or full ISO
  /** Human-entered time like "7:30 PM" (keeps it flexible for your UI). */
  eventTime?: string;
  /** Human location (shown on card). Also store structured city/state for filters. */
  location: string;                   // e.g. "National on 1st, Calgary, AB"
  city?: string;
  state?: string;                     // Province/state filter
  country?: string;
  lat?: number;                       // optional future map features
  lng?: number;

  // Media
  imageUrl: string;                   // image or hero video thumbnail (MVP uses image)

  // Monetization / metadata
  isFree: boolean;                    // true -> show "FREE EVENT", false -> paid
  /** Canonical minimum price */
  priceFrom?: number;
  /** Alias for UI that expects priceMin */
  priceMin?: number;
  ticketUrl?: string;                 // enables "Get tickets" button
  websiteUrl?: string;                // globe icon
  socials?: SocialLink[];             // up to 2 shown on card (per vision)
  sponsored?: boolean;                // used by server to inject at intervals in feed

  // Engagement (separate subcollections: /events/{id}/likes, /events/{id}/comments)
  likesCount?: number;
  commentsCount?: number;

  // Optional viewer-state hints (not persisted on the doc; returned by APIs)
  viewerHasLiked?: boolean;
  isSaved?: boolean;

  // Attendance (optional preview)
  attendees?: string[];               // may be large; consider separate collection if needed

  // Categorization (for filters, badges, analytics)
  activityType?: string;              // e.g. "Hiking", "Car Meets", etc.
  tags?: string[];

  // Server-managed timestamps
  createdAt?: MaybeTime;
  updatedAt?: MaybeTime;
}

/** Minimal shape the Explore feed returns per item (ready for cards). */
export interface EventCardDTO extends Event {
  // Clients can also include UI helpers here if needed later.
}
