// src/app/api/ventures/route.ts
import { safeJson } from '@/lib/safe-json';
import { type NextRequest } from 'next/server';
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import type { Group } from '@/types/group';
import type { FirestoreDataConverter } from 'firebase-admin/firestore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const GROUPS_COLLECTION = 'groups';
const USERS_COLLECTION  = 'users';

const noStore = { 'Cache-Control': 'no-store' as const };

const groupConverter: FirestoreDataConverter<Group> = {
  toFirestore(g: Group) {
    const { id, ...rest } = g;
    return rest as FirebaseFirestore.DocumentData;
  },
  fromFirestore(snapshot: FirebaseFirestore.QueryDocumentSnapshot) {
    return { id: snapshot.id, ...(snapshot.data() as Omit<Group, 'id'>) } as Group;
  },
};

type VentureWithExtras = Group & {
  organizerCity?: string;
  organizerName?: string;
};

export async function GET(request: NextRequest) {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    const { searchParams } = new URL(request.url);
    const stateFilter = searchParams.get('state');
    const city        = searchParams.get('city');
    const wall        = searchParams.get('wall');
    const organizerId = searchParams.get('organizerId');
    const memberId    = searchParams.get('memberId');

    let query = adminDb
      .collection(GROUPS_COLLECTION)
      .withConverter(groupConverter)
      .where('groupType', '==', 'venture') as FirebaseFirestore.Query<Group>;

    if (stateFilter) query = query.where('state', '==', stateFilter);
    if (city)        query = query.where('city', '==', city);
    if (wall)        query = query.where('associatedWall', '==', wall);
    if (organizerId) query = query.where('organizerId', '==', organizerId);
    if (memberId)    query = query.where('members', 'array-contains', memberId);

    // Optional: order by createdAt (may require a composite index with the above where filters)
    // query = query.orderBy('createdAt', 'desc');

    const snapshot = await query.get();
    if (snapshot.empty) {
      return safeJson([] as VentureWithExtras[], { status: 200, headers: noStore });
    }

    // Batch fetch organizer profiles to avoid N+1
    const organizerIds = Array.from(
      new Set(
        snapshot.docs
          .map((d) => d.data().organizerId)
          .filter(Boolean)
      )
    );

    const profileRefs  = organizerIds.map((uid) =>
      adminDb.collection(USERS_COLLECTION).doc(uid)
    );
    const profileSnaps = profileRefs.length
      ? await adminDb.getAll(...profileRefs)
      : [];

    const profileMap = new Map<
      string,
      { name?: string; displayName?: string; city?: string; avatarUrl?: string }
    >();

    profileSnaps.forEach((ps, i) => {
      const uid = organizerIds[i];
      profileMap.set(uid, (ps.exists ? (ps.data() as any) : {}) || {});
    });

    const ventures: VentureWithExtras[] = snapshot.docs.map((doc) => {
      const g = doc.data();
      const p = profileMap.get(g.organizerId) || {};
      return {
        ...g,
        organizerName: (p.name || p.displayName || g.organizerName || '') as string,
        organizerCity: (p.city as string | undefined) || undefined,
      };
    });

    return safeJson(ventures, { status: 200, headers: noStore });
  } catch (error) {
    console.error('Error in GET /api/ventures:', error);
    return safeJson(
      { message: 'An internal server error occurred.' },
      { status: 500, headers: noStore },
    );
  }
}
