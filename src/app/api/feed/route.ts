// src/app/api/feed/route.ts
import { safeJson } from '@/lib/safe-json';
import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { createPost } from '@/services/post-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const noStore = { 'Cache-Control': 'no-store' as const };

const BodySchema = z.object({
  // Accept legacy inputs; we normalize to a single "id"
  userId: z.string().min(1).optional(),     // legacy
  authorId: z.string().min(1).optional(),   // preferred caller field

  content: z.string().trim().min(1, 'Content is required').max(5000),
  tags: z.array(z.string().trim()).max(50).optional(),
  imageUrl: z.string().url().optional().nullable(),
  location: z.string().trim().max(200).optional().nullable(),
  wallSlug: z.string().trim().max(100).optional().nullable(),

  author: z.object({
    id: z.string().optional(),              // legacy nested id
    uid: z.string().optional(),             // legacy nested uid
    name: z.string().nullable().optional(),
    handle: z.string().nullable().optional(),
    avatarUrl: z.string().url().nullable().optional(),
  }).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const json = await req.json().catch(() => null);
    if (!json) {
      return safeJson({ success: false, error: 'Invalid JSON body.' }, { status: 400, headers: noStore });
    }

    const parsed = BodySchema.safeParse(json);
    if (!parsed.success) {
      return safeJson(
        { success: false, error: parsed.error.issues.map(i => i.message).join(', ') },
        { status: 400, headers: noStore }
      );
    }

    const body = parsed.data;

    // Resolve author id from any supported field
    const id =
      body.authorId ||
      body.userId ||
      body.author?.id ||
      body.author?.uid;

    if (!id) {
      return safeJson({ success: false, error: 'Missing user id.' }, { status: 400, headers: noStore });
    }

    // Normalize fields
    const content = body.content.trim();
    const tags = Array.from(
      new Set((body.tags ?? []).map(t => t.trim()).filter(Boolean))
    ).slice(0, 50);
    const imageUrl = body.imageUrl ?? null;
    const location = body.location ?? null;
    const wallSlug = body.wallSlug ?? null;

    // Build author shape that matches CreatePostArgs.author
    const author: {
      uid: string;
      name?: string | null;
      handle?: string | null;
      avatarUrl?: string | null;
    } = {
      uid: id,
      name: body.author?.name ?? null,
      handle: body.author?.handle ? body.author.handle.replace(/^@+/, '') : null,
      avatarUrl: body.author?.avatarUrl ?? null,
    };

    // Call service with only the fields it knows
    const result = await createPost({
      authorId: id,
      content,
      tags,
      imageUrl,
      location,
      wallSlug,
      author,
    });

    return safeJson(result, { status: result.success ? 201 : 400, headers: noStore });
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('Error in create post API:', error);
    return safeJson(
      { success: false, error: 'Internal server error.' },
      { status: 500, headers: noStore }
    );
  }
}
