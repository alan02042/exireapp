// src/app/api/posts/route.ts
import { type NextRequest } from 'next/server';
import { fetchPostsWithPagination } from '@/services/post-service';
import { safeJson } from '@/lib/safe-json';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const NO_STORE = { 'Cache-Control': 'no-store' as const };

function parseBlockedIds(param: string | null, max = 50): string[] {
  if (!param) return [];
  const ids = param
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  // dedupe + cap
  return Array.from(new Set(ids)).slice(0, max);
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);

    const rawLast = searchParams.get('lastVisibleId');
    const lastVisibleId = rawLast && rawLast.trim() !== '' ? rawLast.trim() : undefined;

    const blockedUserIds = parseBlockedIds(searchParams.get('blockedUserIds'));

    const result = await fetchPostsWithPagination(blockedUserIds, lastVisibleId ?? null);

    // Normalize date-like fields for JSON clients
    const posts = result.posts.map((p) => ({
      ...p,
      createdAt: p.createdAt instanceof Date ? p.createdAt.toISOString() : p.createdAt,
      updatedAt:
        p.updatedAt instanceof Date
          ? p.updatedAt.toISOString()
          : (p.updatedAt ?? null),
    }));

    return safeJson(
      { success: true, posts, lastVisibleId: result.lastVisibleId },
      { status: 200, headers: NO_STORE }
    );
  } catch (err: any) {
    // Log server-side, return minimal message client-side
    console.error('GET /api/posts error:', err);
    const message =
      typeof err?.message === 'string' ? err.message : 'An internal server error occurred.';
    return safeJson(
      { success: false, message },
      { status: 500, headers: NO_STORE }
    );
  }
}
