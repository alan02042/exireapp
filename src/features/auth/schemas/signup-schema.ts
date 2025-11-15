// src/features/auth/schemas/signup-schema.ts
import { z } from "zod";

/**
 * Conservative client-side handle base:
 * - optional (undefined) or empty string allowed
 * - we accept leading '@' and strip it
 * - lowercase a–z, 0–9, underscore
 * - length 3..30 when non-empty (server still enforces final validity/uniqueness)
 */
const handleBaseCore = z
  .string()
  .trim()
  .max(64) // allow a bit more before normalization
  .transform((s) => s.replace(/^@+/, "").toLowerCase())
  .refine((s) => s.length === 0 || /^[a-z0-9_]{3,30}$/.test(s), {
    message: "Handle can use a–z, 0–9, underscores (3–30 chars)",
  });

// Accept undefined OR empty string:
const handleBaseSchema = z.union([handleBaseCore, z.literal("").optional()]);

export const signupSchema = z
  .object({
    // Lowercase email for consistency
    email: z.string().trim().email().transform((e) => e.toLowerCase()),
    password: z.string().min(8, "Password must be at least 8 characters"),
    isBusiness: z.boolean().default(false),

    // “First Name” doubles as “Company Name” when isBusiness = true
    firstName: z.string().trim().min(1, "Required"),
    lastName: z.string().trim().optional(),      // hidden when business
    companyName: z.string().trim().optional(),   // virtual mirror of firstName when business

    // Optional: let the user suggest a base; server ensures uniqueness
    handleBase: handleBaseSchema.optional(),
  })
  .superRefine((data, ctx) => {
    // Normalize whitespace-only inputs to empty
    const firstLen = data.firstName?.trim().length ?? 0;
    const lastLen = data.lastName?.trim().length ?? 0;
    const companyLen = data.companyName?.trim().length ?? 0;

    if (data.isBusiness) {
      // Company flow: require a company value (we bind this to firstName input in the UI)
      if (!firstLen && !companyLen) {
        ctx.addIssue({ code: "custom", path: ["firstName"], message: "Company name is required" });
      }
      // (Optional) keep companyName in sync if provided blank — do this in submit handler if desired
    } else {
      // Personal flow: require first + last
      if (!firstLen) {
        ctx.addIssue({ code: "custom", path: ["firstName"], message: "First name is required" });
      }
      if (!lastLen) {
        ctx.addIssue({ code: "custom", path: ["lastName"], message: "Last name is required" });
      }
    }
  });

export type SignupInput = z.infer<typeof signupSchema>;
