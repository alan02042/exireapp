// src/features/business-applications/schemas.ts
import { z } from "zod";

/** ─────────────────────────────────────────────────────────
 * Common primitives
 * ─────────────────────────────────────────────────────────*/
const urlStrict = z.string().url().max(2048, "URL too long");
const maybeUrl = z
  .union([z.string().url().max(2048), z.literal(""), z.undefined(), z.null()])
  .transform((v) => (v === "" ? undefined : v ?? undefined));

const trimmed = (min: number, max: number, msg?: string) =>
  z
    .string()
    .trim()
    .min(min, msg ?? `Must be at least ${min} characters`)
    .max(max, `Must be at most ${max} characters`);

/** ─────────────────────────────────────────────────────────
 * Socials
 * ─────────────────────────────────────────────────────────*/
export const SocialTypeEnum = z.enum([
  "google",
  "facebook",
  "instagram",
  "linkedin",
  "tiktok",
  "youtube",
  "x",
]);
export type SocialType = z.infer<typeof SocialTypeEnum>;

export const SocialLinkSchema = z.object({
  type: SocialTypeEnum,
  url: urlStrict,
});
export type SocialLink = z.infer<typeof SocialLinkSchema>;

/** ─────────────────────────────────────────────────────────
 * NEW (current flow): Submit schema
 * Matches the new BusinessApplicationWizard + submit API
 * ─────────────────────────────────────────────────────────*/
export const BusinessTypeEnum = z.enum([
  "sole_prop",
  "incorporated",
  "cooperative",
  "nonprofit",
]);
export type BusinessType = z.infer<typeof BusinessTypeEnum>;

export const SubmitBusinessApplicationSchema = z
  .object({
    // Identity
    legalName: trimmed(2, 120),

    // Business type
    businessType: BusinessTypeEnum, // required in the new flow

    // Contact / presence
    address: trimmed(5, 200), // required in wizard
    websiteUrl: maybeUrl, // normalized to undefined if empty

    contactEmail: z.string().email().max(200),
    contactPhone: z
      .string()
      .trim()
      .min(7, "Phone looks too short")
      .max(40, "Phone looks too long"),

    // Social links: at least one, at most 7
    socials: z.array(SocialLinkSchema).min(1, "Add at least one social profile").max(7),

    // Ads / promotions
    wantsAdvertising: z.boolean().default(false),
  })
  // Keep the surface compatible by allowing extra keys that might be ignored by the server
  .strict();

export type SubmitBusinessApplicationInput = z.infer<
  typeof SubmitBusinessApplicationSchema
>;

/** ─────────────────────────────────────────────────────────
 * LEGACY (kept for back-compat): Create schema
 * ─────────────────────────────────────────────────────────*/
export const ApplicationCheckSchema = z.object({
  key: trimmed(1, 100),
  passed: z.boolean(),
  weight: z.number().int().min(0).max(100),
});
export type ApplicationCheck = z.infer<typeof ApplicationCheckSchema>;

export const LegacyCreateBusinessApplicationSchema = z.object({
  // identity
  applicantName: trimmed(2, 120),
  businessName: trimmed(2, 120),

  // contact (old names)
  email: z.string().email().max(200),
  phone: z
    .string()
    .trim()
    .min(7, "Phone looks too short")
    .max(40, "Phone looks too long")
    .optional(),

  // presence
  website: maybeUrl,
  socials: z.array(SocialLinkSchema).max(10).optional(),

  // verification & context
  address: trimmed(0, 200).optional(), // optional in legacy
  proofUrl: maybeUrl, // legacy-only
  additionalNotes: trimmed(0, 2000).optional(),

  // optional hints
  score: z.number().int().min(0).max(100).optional(),
  checks: z.array(ApplicationCheckSchema).optional(),
});
export type LegacyCreateBusinessApplicationInput = z.infer<
  typeof LegacyCreateBusinessApplicationSchema
>;

/**
 * Back-compat union:
 *  - Some modules may still import CreateBusinessApplicationInput.
 *  - Keep the name but widen it so both shapes are accepted.
 */
export type CreateBusinessApplicationInput =
  | SubmitBusinessApplicationInput
  | LegacyCreateBusinessApplicationInput;

/** ─────────────────────────────────────────────────────────
 * Admin review schema (approve / reject / request_info)
 * Body for POST /api/business-applications/[id]/review
 * ─────────────────────────────────────────────────────────*/
export const ReviewActionEnum = z.enum(["approve", "reject", "request_info"]);

export const ReviewBusinessApplicationBodySchema = z.object({
  action: ReviewActionEnum,
  notes: trimmed(0, 1000).optional(),
  requestedFields: z.array(z.string().trim().min(1)).max(10).optional(), // used when request_info
});
export type ReviewBusinessApplicationBody = z.infer<
  typeof ReviewBusinessApplicationBodySchema
>;

/** (Deprecated) Original review schema: kept only if some legacy code still imports it. */
export const ReviewBusinessApplicationSchema = z.object({
  uid: trimmed(1, 200), // legacy: application docId == user uid
  action: z.enum(["approve", "deny"]),
  reviewNotes: trimmed(0, 1000).optional(),
});
export type ReviewBusinessApplicationInput = z.infer<
  typeof ReviewBusinessApplicationSchema
>;
