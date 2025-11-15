// src/app/api/squads/route.ts
import { safeJson } from '@/lib/safe-json';
import { NextResponse, type NextRequest } from 'next/server';
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import type { Group } from '@/types/group';
import type { FirestoreDataConverter } from 'firebase-admin/firestore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const GROUPS_COLLECTION = 'groups';
const USERS_COLLECTION  = 'users';

const noStore = { 'Cache-Control': 'no-store' } as const;

const groupConverter: FirestoreDataConverter<Group> = {
  toFirestore(g: Group) {
    const { id, ...rest } = g;
    return rest as FirebaseFirestore.DocumentData;
  },
  fromFirestore(snapshot: FirebaseFirestore.QueryDocumentSnapshot) {
    return { id: snapshot.id, ...(snapshot.data() as Omit<Group, 'id'>) } as Group;
  },
};

type GroupWithExtras = Group & {
  organizerCity?: string;
  organizerName?: string;
};

export async function GET(request: NextRequest) {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    const { searchParams } = new URL(request.url);
    const state       = searchParams.get('state');
    const city        = searchParams.get('city');
    const wall        = searchParams.get('wall');
    const organizerId = searchParams.get('organizerId');
    const memberId    = searchParams.get('memberId');

    let query = adminDb
      .collection(GROUPS_COLLECTION)
      .withConverter(groupConverter)
      .where('groupType', '==', 'squad') as FirebaseFirestore.Query<Group>;

    if (state)       query = query.where('state', '==', state);
    if (city)        query = query.where('city', '==', city);
    if (wall)        query = query.where('associatedWall', '==', wall);
    if (organizerId) query = query.where('organizerId', '==', organizerId);
    if (memberId)    query = query.where('members', 'array-contains', memberId); // members: string[]

    // Optional ordering (requires index with some where combos)
    // query = query.orderBy('createdAt', 'desc');

    const snap = await query.get();
    if (snap.empty) {
      return safeJson([] as GroupWithExtras[], { status: 200, headers: noStore });
    }

    // Batch fetch organizer profiles (avoid N+1)
    const organizerIds = Array.from(
      new Set(
        snap.docs
          .map(d => d.data().organizerId)
          .filter(Boolean)
      )
    );

    const profileRefs  = organizerIds.map(uid => adminDb.collection(USERS_COLLECTION).doc(uid));
    const profileSnaps = profileRefs.length ? await adminDb.getAll(...profileRefs) : [];
    const profileMap   = new Map<string, { name?: string; displayName?: string; city?: string; avatarUrl?: string }>();

    profileSnaps.forEach((ps, i) => {
      const uid = organizerIds[i];
      profileMap.set(uid, (ps.exists ? (ps.data() as any) : {}) || {});
    });

    const groups: GroupWithExtras[] = snap.docs.map(doc => {
      const g = doc.data();
      const p = profileMap.get(g.organizerId) || {};
      return {
        ...g,
        organizerName: (p.name || p.displayName || g.organizerName || '') as string,
        organizerCity: (p.city as string | undefined) || undefined,
      };
    });

    return safeJson(groups, { status: 200, headers: noStore });
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('[GET /api/squads] error:', error);
    return safeJson(
      { message: 'Failed to fetch squads' },
      { status: 500, headers: noStore }
    );
  }
}
