// src/app/api/posts/[postId]/route.ts
import { safeJson } from '@/lib/safe-json';
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { adminAuth } from '@/lib/firebase-admin';
import { updatePost, type UpdatePostPayload } from '@/services/post-service';
import { moderateText } from '@/services/content-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const PatchBody = z.union([
  z.string().trim().min(1, 'Content cannot be empty'), // legacy: raw string body
  z.object({
    content: z.string().trim().min(1).optional(),
    imageUrl: z.string().url().nullable().optional(),
    location: z.string().trim().max(200).nullable().optional(),
  }),
]);

export async function PATCH(
  req: NextRequest,
  { params }: { params: { postId: string } }
) {
  try {
    const { postId } = params || {};
    if (!postId) {
      return safeJson({ message: 'Post ID is required.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
    }

    // Auth: require Firebase ID token (revocation-aware)
    const authHeader = req.headers.get('authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
    if (!token) {
      return safeJson({ message: 'Missing token' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
    }
    const decoded = await adminAuth.verifyIdToken(token, true);
    const id = decoded.uid;

    // Parse + validate body (accept JSON or plain text)
    const raw = await req.text();
    let parsedBody: unknown;
    try {
      parsedBody = raw.trim().startsWith('{') ? JSON.parse(raw) : raw;
    } catch {
      parsedBody = raw; // let Zod validate the string case
    }

    const parsed = PatchBody.safeParse(parsedBody);
    if (!parsed.success) {
      return safeJson(
        { message: parsed.error.issues.map(i => i.message).join(', ') },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    // Build UpdatePostPayload or string
    let update: string | UpdatePostPayload;
    if (typeof parsed.data === 'string') {
      // Optional best-effort moderation
      try { await moderateText(parsed.data); } catch {}
      update = parsed.data; // legacy: content-only string
    } else {
      const { content, imageUrl, location } = parsed.data;
      if (content === undefined && imageUrl === undefined && location === undefined) {
        return safeJson({ message: 'No valid fields to update.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
      }
      // Optional best-effort moderation
      if (typeof content === 'string' && content.trim()) {
        try { await moderateText(content.trim()); } catch {}
      }
      update = { content, imageUrl: imageUrl ?? null, location: location ?? null };
    }

    // Use id (not uid alias) everywhere in app code
    await updatePost(postId, id, update);

    return safeJson({ ok: true }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
  } catch (err: any) {
    // eslint-disable-next-line no-console
    console.error('PATCH /api/posts/[postId] error:', err);
    const msg = typeof err?.message === 'string' ? err.message : 'Failed to update';
    const status =
      msg.includes('Post not found') ? 404 :
      msg.includes('edit your own posts') ? 403 :
      msg.toLowerCase().includes('token') ? 401 :
      400;
    return safeJson({ message: msg }, { status, headers: { 'Cache-Control': 'no-store' } });
  }
}

// Optional: keep PUT working by delegating to PATCH
export async function PUT(req: NextRequest, ctx: { params: { postId: string } }) {
  return PATCH(req, ctx);
}
