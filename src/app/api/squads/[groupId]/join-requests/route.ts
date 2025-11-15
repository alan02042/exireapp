// src/app/api/squads/[groupId]/members/route.ts
import { NextResponse, type NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { adminDb, adminAuth } from '@/lib/firebase-admin';
import type { UserProfile } from '@/types/user';
import { safeJson } from '@/lib/safe-json';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const GROUPS_COLLECTION = 'groups';
const USERS_COLLECTION = 'users';
const noStore = { 'Cache-Control': 'no-store' as const };

function bearer(req: NextRequest): string | null {
  const authz = req.headers.get('authorization') || '';
  const m = authz.match(/^Bearer\s+(.+)$/i);
  return m?.[1]?.trim() || null;
}

async function resolveId(req: NextRequest): Promise<string | null> {
  // 1) Try session cookie (revocation-aware)
  const session = cookies().get('session')?.value;
  if (session) {
    try {
      const decoded = await adminAuth.verifySessionCookie(session, true);
      return decoded.uid;
    } catch {}
  }
  // 2) Fall back to Bearer ID token (revocation-aware)
  const tok = bearer(req);
  if (tok) {
    try {
      const decoded = await adminAuth.verifyIdToken(tok, true);
      return decoded.uid;
    } catch {}
  }
  return null;
}

function toISO(ts: any): string | null {
  try {
    if (ts?.toDate) return ts.toDate().toISOString();
    if (typeof ts === 'string') return new Date(ts).toISOString();
    if (ts?._seconds != null && ts?._nanoseconds != null) {
      const ms = ts._seconds * 1000 + Math.floor(ts._nanoseconds / 1e6);
      return new Date(ms).toISOString();
    }
    if (ts?.seconds != null && ts?.nanoseconds != null) {
      const ms = ts.seconds * 1000 + Math.floor(ts.nanoseconds / 1e6);
      return new Date(ms).toISOString();
    }
  } catch {}
  return null;
}

export async function GET(request: NextRequest, { params }: { params: { groupId: string } }) {
  try {
    const groupId = params?.groupId;
    if (!groupId) {
      return safeJson({ message: 'Group ID is required.' }, { status: 400 });
    }

    const id = await resolveId(request);
    if (!id) {
      return safeJson({ message: 'Unauthorized' }, { status: 401, headers: noStore });
    }

    // Verify the caller is the organizer (tolerate alternate field names)
    const groupRef = adminDb.collection(GROUPS_COLLECTION).doc(groupId);
    const groupSnap = await groupRef.get();
    if (!groupSnap.exists) {
      return safeJson({ message: 'Group not found' }, { status: 404, headers: noStore });
    }
    const group = groupSnap.data() as any;
    const organizerId =
      group?.organizerId ??
      group?.hostId ??
      group?.ownerId ??
      group?.createdBy ??
      null;

    if (!organizerId || organizerId !== id) {
      return safeJson({ message: 'Forbidden: Not the group organizer' }, { status: 403, headers: noStore });
    }

    // Load join requests (optionally filter by ?status=pending|approved|rejected)
    const statusFilter = request.nextUrl.searchParams.get('status');
    let jrQuery: FirebaseFirestore.Query = groupRef.collection('joinRequests');

    if (statusFilter) {
      jrQuery = jrQuery.where('status', '==', statusFilter);
    }

    // Prefer ordering by createdAt if present
    try {
      jrQuery = jrQuery.orderBy('createdAt', 'asc');
    } catch {
      // if no index/field, we’ll sort in memory after
    }

    const jrSnap = await jrQuery.get();

    if (jrSnap.empty) {
      return safeJson({ requests: [] }, { status: 200, headers: noStore });
    }

    // Collect unique requester ids
    const requesterIds = Array.from(
      new Set(jrSnap.docs.map((d) => String((d.data() as any)?.userId ?? (d.data() as any)?.uid ?? '')))
    ).filter(Boolean);

    // Batch fetch user profiles (chunk if large)
    const CHUNK = 400;
    const profileMap = new Map<string, Partial<UserProfile>>();

    for (let i = 0; i < requesterIds.length; i += CHUNK) {
      const slice = requesterIds.slice(i, i + CHUNK);
      const refs = slice.map((uid) => adminDb.collection(USERS_COLLECTION).doc(uid));
      const snaps = await adminDb.getAll(...refs);
      snaps.forEach((snap, idx) => {
        const uid = slice[idx];
        profileMap.set(uid, (snap.exists ? (snap.data() as UserProfile) : {}) || {});
      });
    }

    // Build response objects
    let requests = jrSnap.docs.map((doc) => {
      const data = (doc.data() || {}) as any;
      const requesterId = String(data.userId ?? data.uid ?? '');
      const p = profileMap.get(requesterId) || {};
      const createdAtISO = toISO(data.createdAt);

      return {
        id: doc.id,
        userId: requesterId,                            // ID-first (matches /users/{id})
        userName: (p as any).name || 'Unknown User',
        userAvatarUrl: (p as any).avatarUrl || (p as any).photoURL || '',
        status: data.status ?? null,                    // e.g., 'pending' | 'approved' | 'rejected'
        createdAt: createdAtISO,
      };
    });

    // Ensure stable ordering if we couldn’t order in Firestore
    requests = requests.sort((a, b) => {
      const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
      const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
      return ta - tb;
    });

    return safeJson({ requests }, { status: 200, headers: noStore });
  } catch (error) {
    console.error('Error fetching join requests:', error);
    return safeJson({ message: 'Failed to fetch join requests' }, { status: 500 });
  }
}
