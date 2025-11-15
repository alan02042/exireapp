// src/app/api/posts/create/route.ts
import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { adminAuth } from '@/lib/firebase-admin';
import { createPost } from '@/services/post-service';
import { cookies } from 'next/headers';
import { safeJson } from '@/lib/safe-json';
import { moderateText } from '@/services/content-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const BodySchema = z.object({
  content: z.string().trim().min(1, 'Content is required').max(5000),
  tags: z.array(z.string().trim()).max(50).optional(),
  imageUrl: z.string().url().optional().nullable(),
  location: z.string().trim().max(200).optional().nullable(),
  wallSlug: z.string().trim().max(100).optional().nullable(),
  author: z
    .object({
      name: z.string().nullable().optional(),
      handle: z.string().nullable().optional(),
      avatarUrl: z.string().url().nullable().optional(),
    })
    .optional(),
  // legacy flat fallbacks (optional)
  authorId: z.string().optional(),
  authorName: z.string().nullable().optional(),
  authorHandle: z.string().nullable().optional(),
  authorAvatarUrl: z.string().url().nullable().optional(),
});

async function getCallerId(req: NextRequest): Promise<string | null> {
  // Prefer revocation-aware session cookie
  const session = cookies().get('session')?.value ?? null;
  if (session) {
    try {
      const d = await adminAuth.verifySessionCookie(session, true);
      return d.uid;
    } catch {
      // fall through to bearer check
    }
  }
  // Fallback: Bearer ID token (also revocation-aware)
  const authz = req.headers.get('authorization') || '';
  const m = authz.match(/^Bearer\s+(.+)$/i);
  if (m?.[1]) {
    try {
      const d = await adminAuth.verifyIdToken(m[1], true);
      return d.uid;
    } catch {
      return null;
    }
  }
  return null;
}

export async function POST(req: NextRequest) {
  try {
    // 1) Auth (session cookie preferred; bearer fallback)
    const id = await getCallerId(req);
    if (!id) {
      return safeJson({ success: false, error: 'Unauthorized' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
    }

    // 2) Parse + validate body
    const json = await req.json().catch(() => null);
    if (!json) {
      return safeJson({ success: false, error: 'Invalid JSON body' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
    }
    const parsed = BodySchema.safeParse(json);
    if (!parsed.success) {
      return safeJson(
        { success: false, error: parsed.error.issues.map(i => i.message).join(', ') },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    // 3) Normalize inputs
    const body = parsed.data;
    const content = body.content.trim();
    const tags = Array.from(new Set((body.tags ?? []).map(t => t.trim()).filter(Boolean))).slice(0, 50);
    const imageUrl = body.imageUrl ?? null;
    const location = body.location ?? null;
    const wallSlug = body.wallSlug ?? null;

    // 3.1) Best-effort moderation (don’t block on errors)
    try { await moderateText(content); } catch {}

    // 4) Build author shape (ID-first; keep `uid` mirror for legacy)
    const authorName = body.author?.name ?? body.authorName ?? null;
    const authorHandle = body.author?.handle ?? body.authorHandle ?? null;
    const authorAvatarUrl = body.author?.avatarUrl ?? body.authorAvatarUrl ?? null;

    // 5) Create post (service expects ID-first fields)
    const result = await createPost({
      content,
      tags,
      imageUrl,
      location,
      wallSlug,
      author: {
        uid: id,
        name: authorName,
        handle: authorHandle,
        avatarUrl: authorAvatarUrl,
      },
      // optional legacy mirrors for older readers/indexes
      authorId: id,
      authorName,
      authorHandle,
      authorAvatarUrl,
    });

    return safeJson(result, {
      status: result.success ? 201 : 400,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('❌ Error creating post:', error);
    return safeJson(
      { success: false, error: 'Internal server error' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
