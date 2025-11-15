// src/lib/validation/event-schema.ts
import { z } from 'zod';

/* ----------------------------- enums & helpers ---------------------------- */

export const socialTypeEnum = z.enum([
  'google',
  'facebook',
  'instagram',
  'linkedin',
  'tiktok',
  'youtube',
  'x',
]);

export const socialLinkSchema = z.object({
  type: socialTypeEnum,
  url: z.string().url().max(500),
});

/**
 * ISO date or full ISO string.
 * Keep this permissive for MVP; you can tighten later with a regex if needed.
 */
const eventDateString = z.string().trim().min(4).max(30);

/** Human-entered time like "7:30 PM" (keep flexible per your vision). */
const eventTimeString = z.string().trim().min(1).max(20);

/* --------------------------------- create --------------------------------- */

export const createEventSchema = z.object({
  // content
  name: z.string().trim().min(3, 'Name must be at least 3 characters').max(120),
  description: z
    .string()
    .trim()
    .min(20, 'Description must be at least 20 characters')
    .max(2000, 'Description cannot exceed 2000 characters'),

  // when & where
  eventDate: eventDateString,
  eventTime: eventTimeString.optional(),
  location: z.string().trim().min(3).max(200),
  city: z.string().trim().min(1).max(100).optional(),
  state: z.string().trim().min(1).max(100).optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),

  // media
  imageUrl: z.string().url().max(2000),

  // monetization
  isFree: z.boolean(),
  priceFrom: z.number().nonnegative().max(1_000_000).optional(),
  ticketUrl: z.string().url().max(2000).optional(),
  websiteUrl: z.string().url().max(2000).optional(),
  socials: z.array(socialLinkSchema).max(6).optional(),

  // server will ultimately decide if this is honored (verified businesses only)
  sponsored: z.boolean().optional(),

  // categorization
  activityType: z.string().trim().min(1).max(60).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
});

export type CreateEventInput = z.infer<typeof createEventSchema>;

/* --------------------------------- update --------------------------------- */
/**
 * Fields allowed to update after creation (organizer-owned edits).
 * Adjust as needed — for MVP we allow most user-entered fields to be edited.
 */
export const updateEventSchema = z
  .object({
    name: z.string().trim().min(3).max(120).optional(),
    description: z.string().trim().min(20).max(2000).optional(),

    eventDate: eventDateString.optional(),
    eventTime: eventTimeString.optional(),
    location: z.string().trim().min(3).max(200).optional(),
    city: z.string().trim().min(1).max(100).optional(),
    state: z.string().trim().min(1).max(100).optional(),
    lat: z.number().optional(),
    lng: z.number().optional(),

    imageUrl: z.string().url().max(2000).optional(),

    isFree: z.boolean().optional(),
    priceFrom: z.number().nonnegative().max(1_000_000).optional(),
    ticketUrl: z.string().url().max(2000).optional(),
    websiteUrl: z.string().url().max(2000).optional(),
    socials: z.array(socialLinkSchema).max(6).optional(),

    // sponsored stays server-controlled; ignore client attempts on update
    sponsored: z.never().optional(),

    activityType: z.string().trim().min(1).max(60).optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
  })
  .refine(obj => Object.keys(obj).length > 0, {
    message: 'No fields to update',
    path: [],
  });

export type UpdateEventInput = z.infer<typeof updateEventSchema>;
