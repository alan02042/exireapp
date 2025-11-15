// src/app/api/explore/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import type { Event } from '@/types/event';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

type Api<T> = { success: true; data: T } | { success: false; message: string };

type CursorShape = {
  eventDate: string;    // same type as stored (ISO/date-only string)
  createdAtMs: number;  // createdAt as millis
};

const noStore = { 'Cache-Control': 'no-store' as const };

function parseBool(v: string | null): boolean | null {
  if (v == null) return null;
  const s = v.trim().toLowerCase();
  if (s === 'true') return true;
  if (s === 'false') return false;
  return null;
}

function encodeCursor(c: CursorShape): string {
  return Buffer.from(JSON.stringify(c)).toString('base64url');
}
function decodeCursor(s: string): CursorShape | null {
  try {
    const o = JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));
    if (
      typeof o?.eventDate === 'string' &&
      typeof o?.createdAtMs === 'number' &&
      Number.isFinite(o.createdAtMs)
    ) {
      return o as CursorShape;
    }
  } catch {
    /* noop */
  }
  return null;
}

/** Build the Firestore query for events feed (non-sponsored). */
function buildEventsQuery(
  adminDb: FirebaseFirestore.Firestore,
  args: {
    state: string;
    limit: number;
    cursor?: CursorShape | null;
    isFree?: boolean | null;
    activityType?: string | null;
    city?: string | null;
  }
) {
  const { state, limit, cursor, isFree, activityType, city } = args;

  let q: FirebaseFirestore.Query = adminDb
    .collection('events')
    .where('state', '==', state)
    .orderBy('eventDate', 'desc')
    .orderBy('createdAt', 'desc')
    .limit(limit);

  if (typeof isFree === 'boolean') {
    q = q.where('isFree', '==', isFree);
  }
  if (activityType && activityType.trim()) {
    q = q.where('activityType', '==', activityType.trim());
  }
  if (city && city.trim()) {
    q = q.where('city', '==', city.trim());
  }

  if (cursor) {
    // eventDate is a string in your model; createdAt is a Timestamp
    q = q.startAfter(cursor.eventDate, Timestamp.fromMillis(cursor.createdAtMs));
  }

  return q;
}

/** Sponsored pool query (short list; refreshed per page). */
async function getSponsoredPool(
  adminDb: FirebaseFirestore.Firestore,
  state: string,
  poolSize = 24
) {
  const q = adminDb
    .collection('events')
    .where('state', '==', state)
    .where('sponsored', '==', true)
    .orderBy('eventDate', 'desc')
    .limit(poolSize);

  const snap = await q.get();
  if (snap.empty) return [] as Event[];
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as Event));
}

/**
 * Interleave sponsored items into the organic list at a fixed cadence.
 * - No duplicates (by id)
 * - Result length capped to `limit`
 * - Cursor is based on last ORGANIC item
 */
function injectSponsored(
  organic: Event[],
  sponsoredPool: Event[],
  limit: number,
  every = 6
): { merged: Event[]; lastOrganicForCursor: Event | null } {
  if (!organic.length) {
    // If no organic items, we can still show sponsored (optional),
    // but we do not advance cursor.
    return { merged: sponsoredPool.slice(0, limit), lastOrganicForCursor: null };
  }

  const used = new Set(organic.map((e) => e.id));
  const sponsored = sponsoredPool.filter((s) => !used.has(s.id));

  const result: Event[] = [];
  let sIdx = 0;

  for (let i = 0; i < organic.length && result.length < limit; i++) {
    result.push(organic[i]);

    const shouldInsert = (i + 1) % every === 0;
    if (shouldInsert && sIdx < sponsored.length && result.length < limit) {
      result.push(sponsored[sIdx++]);
    }
  }

  // Top-up if short
  while (result.length < limit && sIdx < sponsored.length) {
    result.push(sponsored[sIdx++]);
  }

  const lastOrganicForCursor = organic.length ? organic[organic.length - 1] : null;
  return { merged: result.slice(0, limit), lastOrganicForCursor };
}

export async function GET(req: NextRequest) {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    const { searchParams } = new URL(req.url);
    const state = (searchParams.get('state') || '').trim();
    if (!state) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Missing required query param: state' },
        { status: 400, headers: noStore }
      );
    }

    const limitParam = Number(searchParams.get('limit') || '20');
    const limit = Math.max(1, Math.min(50, Number.isFinite(limitParam) ? limitParam : 20));

    const isFree = parseBool(searchParams.get('isFree'));
    const activityType = searchParams.get('activityType');
    const city = searchParams.get('city');

    const cursorParam = searchParams.get('cursor');
    const cursor = cursorParam ? decodeCursor(cursorParam) : null;

    // 1) Organic events
    const organicSnap = await buildEventsQuery(adminDb, {
      state,
      limit,
      cursor,
      isFree,
      activityType,
      city,
    }).get();

    const organic: Event[] = organicSnap.docs.map(
      (d) => ({ id: d.id, ...(d.data() as any) } as Event)
    );

    // 2) Sponsored pool
    const sponsoredPool = await getSponsoredPool(adminDb, state, 24);

    // 3) Interleave
    const CADENCE = 6;
    const { merged, lastOrganicForCursor } = injectSponsored(
      organic,
      sponsoredPool,
      limit,
      CADENCE
    );

    // 4) Next cursor (based on last ORGANIC item)
    let nextCursor: string | undefined;
    if (organic.length > 0 && lastOrganicForCursor) {
      const createdAt = (lastOrganicForCursor as any)?.createdAt;
      let createdAtMs = 0;

      if (createdAt?.seconds != null && createdAt?.nanoseconds != null) {
        createdAtMs = createdAt.seconds * 1000 + Math.floor(createdAt.nanoseconds / 1e6);
      } else if (
        typeof createdAt?._seconds === 'number' &&
        typeof createdAt?._nanoseconds === 'number'
      ) {
        createdAtMs = createdAt._seconds * 1000 + Math.floor(createdAt._nanoseconds / 1e6);
      } else if (createdAt instanceof Date) {
        createdAtMs = createdAt.getTime();
      } else if (typeof createdAt === 'string') {
        const t = Date.parse(createdAt);
        createdAtMs = Number.isFinite(t) ? t : 0;
      }

      const c: CursorShape = {
        eventDate: (lastOrganicForCursor as any).eventDate || '',
        createdAtMs: createdAtMs || 0,
      };
      nextCursor = encodeCursor(c);
    }

    return NextResponse.json<Api<{ items: Event[]; nextCursor?: string }>>(
      { success: true, data: { items: merged, nextCursor } },
      { headers: noStore }
    );
  } catch (err: any) {
    // eslint-disable-next-line no-console
    console.error('[api.explore] error', err);
    return NextResponse.json<Api<never>>(
      { success: false, message: 'Failed to load explore feed.' },
      { status: 500, headers: noStore }
    );
  }
}
