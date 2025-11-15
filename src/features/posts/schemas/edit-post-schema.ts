// src/features/posts/schemas/edit-post-schema.ts
import { z } from 'zod';

const POST_CONTENT_MAX = 1000;
const LOCATION_MAX = 120;

export const editPostSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, { message: 'Post content cannot be empty.' })
    .max(POST_CONTENT_MAX, { message: `Post content cannot exceed ${POST_CONTENT_MAX} characters.` }),
  location: z
    .string()
    .trim()
    .max(LOCATION_MAX, { message: `Location cannot exceed ${LOCATION_MAX} characters.` })
    .transform((v) => (v.length ? v : undefined))
    .optional(),
});

export type EditPostFormValues = z.infer<typeof editPostSchema>;
