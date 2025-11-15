// src/features/posts/schemas/post-schema.ts
import { z } from 'zod';

/** Limits */
const CONTENT_MAX = 1000;
const LOCATION_MAX = 120;
const WALL_SLUG_MAX = 64;

/** Normalize tags like the server does */
const tagsSchema = z
  .array(z.string())
  .optional()
  .transform((arr) => {
    if (!Array.isArray(arr)) return [];
    const cleaned = arr
      .map((t) => (typeof t === 'string' ? t.trim().toLowerCase() : ''))
      .filter(Boolean);
    return Array.from(new Set(cleaned));
  });

/**
 * Author info embedded in each post (denormalized).
 * Canonical identity is the Firebase Auth **uid**.
 */
export const authorInfoSchema = z.object({
  uid: z.string().min(1, { message: 'Author UID is required.' }),
  name: z.string().trim().min(1, { message: 'Author name is required.' }),
  handle: z.string().trim().optional().nullable(),
  avatarUrl: z.string().url().optional().nullable(),
  photoURL: z.string().url().optional().nullable(),
});

/**
 * Validation schema for creating a new post.
 * (Counters are server-owned — not included here.)
 */
export const postSchema = z
  .object({
    content: z
      .string()
      .trim()
      .min(1, { message: 'Post content cannot be empty.' })
      .max(CONTENT_MAX, { message: `Post content cannot exceed ${CONTENT_MAX} characters.` }),

    author: authorInfoSchema, // used for optimistic UI only; server derives from token

    imageUrl: z
      .string()
      .url()
      .optional()
      .nullable()
      // Treat empty strings as null for safety
      .transform((v) => (v && v.trim() ? v : null)),

    location: z
      .string()
      .trim()
      .max(LOCATION_MAX, { message: `Location cannot exceed ${LOCATION_MAX} characters.` })
      // Normalize empty input to undefined so you don’t store ''
      .transform((v) => (v.length ? v : undefined))
      .optional(),

    tags: tagsSchema,

    // Wall posting (UI-only flags; server expects wallSlug)
    postToSpecificWall: z.boolean().optional().default(false),
    selectedWallForPost: z
      .string()
      .trim()
      .max(WALL_SLUG_MAX, { message: `Wall slug cannot exceed ${WALL_SLUG_MAX} characters.` })
      .regex(/^[a-z0-9-]+$/i, { message: 'Wall slug may contain letters, numbers, and hyphens only.' })
      .transform((v) => (v ? v.toLowerCase() : v))
      .optional(),
  })
  .refine(
    (data) =>
      data.postToSpecificWall ? Boolean(data.selectedWallForPost && data.selectedWallForPost.trim()) : true,
    {
      message: 'Please select a wall if you choose to post to a specific wall.',
      path: ['selectedWallForPost'],
    }
  );

export type PostInput = z.infer<typeof postSchema>;
