// src/app/api/walls/categories/route.ts
import { safeJson } from '@/lib/safe-json';
import { NextRequest } from 'next/server';
import { getWallCategories } from '@/services/wall-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const baseHeaders = {
  'Cache-Control': 'no-store',
  Vary: 'Cookie, Authorization',
} as const;

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const city = searchParams.get('city');

  try {
    const categories = await getWallCategories({ city });
    return safeJson(categories, { status: 200, headers: baseHeaders });
  } catch (error) {
    console.error('[GET /api/walls/categories] error:', error);
    return safeJson(
      { message: 'Internal server error.' },
      { status: 500, headers: baseHeaders }
    );
  }
}
