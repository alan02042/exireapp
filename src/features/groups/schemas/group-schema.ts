import { z } from "zod";

/** Shared across venture + squad */
const base = z.object({
  name: z.string().min(3, "Group name must be at least 3 characters long.").max(100, "Group name cannot be longer than 100 characters."),
  description: z.string().min(10, "Description must be at least 10 characters long.").max(500, "Description cannot be longer than 500 characters."),
  organizerId: z.string().min(1, "Organizer ID is required."),
  organizerName: z.string().min(1, "Organizer name is required."),
  isPrivate: z.boolean().default(true),

  // Chosen canonical category field
  associatedWall: z.string().min(1, "Wall category is required."),

  // (Deprecated) precise address; keep optional for backward compat
  location: z.string().max(100).optional(),

  imageUrl: z.string().url().optional(),
  maxParticipants: z.number().int().min(1, "Group must have at least 1 participant.").optional(),

  // New flexible location approach
  city: z.string().optional(),
  state: z.string().optional(),
  mapsLink: z
    .string()
    .url("Must be a valid link")
    .optional(),
});

/** Venture-only */
const ventureFields = z.object({
  groupType: z.literal("venture"),
  eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Event date must be YYYY-MM-DD"),
  eventTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Event time must be HH:MM (24h)"),
  // forbid squad-only fields
  frequency: z.never().optional(),
  dayOfWeek: z.never().optional(),
  suggestedTime: z.never().optional(),
});

/** Squad-only (no superRefine here!) */
const squadFields = z.object({
  groupType: z.literal("squad"),
  frequency: z.enum(["daily", "weekly", "monthly"], { required_error: "Frequency is required." }),
  dayOfWeek: z.enum(["monday","tuesday","wednesday","thursday","friday","saturday","sunday"]).optional(),
  suggestedTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be HH:MM (24h)"),
  // forbid venture-only fields
  eventDate: z.never().optional(),
  eventTime: z.never().optional(),
});

const venture = base.merge(ventureFields);
const squad   = base.merge(squadFields);

export const groupSchema = z
  .discriminatedUnion("groupType", [venture, squad])
  .superRefine((data, ctx) => {
    // --- Squad extra: day required unless daily ---
    if (data.groupType === "squad" && data.frequency !== "daily" && !data.dayOfWeek) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["dayOfWeek"],
        message: "Day is required unless frequency is daily.",
      });
    }

    // --- Location choice rule (both types): require city+state OR mapsLink ---
    const hasCity = !!data.city?.trim();
    const hasState = !!data.state?.trim();
    const hasCityState = hasCity && hasState;
    const hasLink = !!data.mapsLink?.trim();

    if (!hasCityState && !hasLink) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["location"], // synthetic path for a top-level error
        message: "Either city & state or a Google Maps link is required.",
      });
    }

    // --- Light guard that mapsLink is a Google Maps URL ---
    if (hasLink) {
      const ok = /^https?:\/\/(maps\.google\.com\/|goo\.gl\/maps\/|maps\.app\.goo\.gl\/)/i.test(data.mapsLink!);
      if (!ok) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["mapsLink"],
          message: "Please paste a Google Maps link.",
        });
      }
    }
  });

export type GroupInput = z.infer<typeof groupSchema>;
