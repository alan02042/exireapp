// src/app/api/search/key/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { adminAuth } from '@/lib/firebase-admin';
import crypto from 'crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const APP_ID = process.env.NEXT_PUBLIC_ALGOLIA_APP_ID;
const PARENT_SEARCH_KEY = process.env.ALGOLIA_SEARCH_ONLY_API_KEY; // search-only key

const noStore = { 'Cache-Control': 'no-store' as const };

/** Build a canonical, URL-encoded query string with stable key order */
function buildQueryString(restrictions: Record<string, unknown>): string {
  const pairs: string[] = [];
  const toStr = (v: unknown) => {
    if (Array.isArray(v)) return v.join(',');
    if (v !== null && typeof v === 'object') return JSON.stringify(v);
    return String(v);
  };
  Object.keys(restrictions)
    .sort()
    .forEach((k) => {
      const v = (restrictions as any)[k];
      if (v === undefined || v === null) return;
      pairs.push(`${encodeURIComponent(k)}=${encodeURIComponent(toStr(v))}`);
    });
  return pairs.join('&');
}

/** Per Algolia: HMAC-SHA256(queryString) + queryString, then base64 */
function generateSecuredKey(parentKey: string, restrictions: Record<string, unknown>): string {
  const query = buildQueryString(restrictions);
  const signature = crypto.createHmac('sha256', parentKey).update(query).digest('hex');
  return Buffer.from(`${signature}${query}`, 'utf8').toString('base64');
}

function bearer(req: NextRequest): string | null {
  const authz = req.headers.get('authorization') || '';
  const m = authz.match(/^Bearer\s+(.+)$/i);
  return m?.[1]?.trim() || null;
}

export async function GET(req: NextRequest) {
  try {
    // Env guard
    if (!APP_ID || !PARENT_SEARCH_KEY) {
      return NextResponse.json(
        { message: 'Server misconfigured' },
        { status: 500, headers: noStore }
      );
    }

    // Auth (revocation-aware)
    const token = bearer(req);
    if (!token) {
      return NextResponse.json({ message: 'Missing token' }, { status: 401, headers: noStore });
    }
    const decoded = await adminAuth.verifyIdToken(token, true).catch(() => null);
    if (!decoded?.uid) {
      return NextResponse.json({ message: 'Invalid token' }, { status: 401, headers: noStore });
    }
    const id = decoded.uid;

    // Restrictions — keep minimal and ID-first
    // If you later want different indices per env, set ALGOLIA_RESTRICT_INDICES="exire_posts,exire_groups"
    const restrictIndicesEnv = process.env.ALGOLIA_RESTRICT_INDICES || 'exire_posts,exire_groups';
    const restrictIndices = restrictIndicesEnv
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
      .join(',');

    const validUntil = Math.floor(Date.now() / 1000) + 60 * 60; // 1h

    const restrictions = {
      userToken: id,
      validUntil,
      restrictIndices,
      // Example: server-enforced filters (uncomment if needed)
      // filters: `state:${decoded.state ?? 'Alberta'}`
    };

    const apiKey = generateSecuredKey(PARENT_SEARCH_KEY, restrictions);

    return NextResponse.json(
      { appId: APP_ID, apiKey, validUntil },
      { status: 200, headers: noStore }
    );
  } catch (err: any) {
    const code = err?.code || '';
    if (String(code).startsWith('auth/')) {
      return NextResponse.json({ message: 'Invalid token' }, { status: 401, headers: noStore });
    }
    // eslint-disable-next-line no-console
    console.error('[/api/search/key] error:', err);
    return NextResponse.json({ message: 'Server error' }, { status: 500, headers: noStore });
  }
}
