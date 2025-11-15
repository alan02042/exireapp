// src/app/ventures/page.tsx
import AppLayout from '@/components/layout/AppLayout';
import { ScrollMemory } from '@/components/nav/useScrollMemory';
import VenturesPage from '@/features/groups/pages/VenturesPage';
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import type { Group } from '@/types/group';
import type { FirestoreDataConverter } from 'firebase-admin/firestore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const GROUPS_COLLECTION = 'groups';

const groupConverter: FirestoreDataConverter<Group> = {
  toFirestore(g: Group) {
    const { id, ...rest } = g;
    return rest as FirebaseFirestore.DocumentData;
  },
  fromFirestore(snapshot: FirebaseFirestore.QueryDocumentSnapshot) {
    return { id: snapshot.id, ...(snapshot.data() as Omit<Group, 'id'>) } as Group;
  },
};

// Make a JSON-safe copy of a group for the client
function serializeGroup(g: any) {
  const ts = (v: any) =>
    v && typeof v.toMillis === 'function'
      ? v.toMillis()
      : v instanceof Date
      ? v.getTime()
      : v ?? null;

  const serialize = (val: any): any => {
    if (val == null) return val;
    if (typeof val?.toMillis === 'function') return val.toMillis(); // Timestamp
    if (val instanceof Date) return val.getTime();
    if (
      val?.latitude !== undefined &&
      val?.longitude !== undefined &&
      typeof val.latitude === 'number'
    ) {
      return { lat: val.latitude, lng: val.longitude }; // GeoPoint
    }
    if (typeof val?.path === 'string') return val.path; // DocumentReference
    if (Array.isArray(val)) return val.map(serialize);
    if (typeof val === 'object') {
      const o: Record<string, any> = {};
      for (const [k, v] of Object.entries(val)) o[k] = serialize(v);
      return o;
    }
    return val;
  };

  const out = serialize(g);
  out.createdAt = ts(g.createdAt);
  out.updatedAt = ts(g.updatedAt);
  out.eventDate = ts(g.eventDate);
  out.eventTime = ts(g.eventTime);
  return out;
}

type GroupWithOrganizerCity = Group & { organizerCity?: string };

export default async function Page({
  searchParams,
}: {
  searchParams?: { state?: string; city?: string };
}) {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  const state = searchParams?.state?.trim();
  const city = searchParams?.city?.trim();

  let query = adminDb
    .collection(GROUPS_COLLECTION)
    .withConverter(groupConverter)
    .where('groupType', '==', 'venture') as FirebaseFirestore.Query<Group>;

  if (state) query = query.where('state', '==', state);
  if (city) query = query.where('city', '==', city);

  const snap = await query.get();

  const initialGroupsPlain = await Promise.all(
    snap.docs.map(async (doc) => {
      const g = doc.data() as GroupWithOrganizerCity;
      try {
        if (g.organizerId) {
          const userSnap = await adminDb.collection('users').doc(g.organizerId).get();
          g.organizerCity = userSnap.exists
            ? (userSnap.data()?.city as string | undefined)
            : undefined;
        }
      } catch {
        // ignore join errors; keep group data
      }
      return serializeGroup(g);
    }),
  );

  return (
    <AppLayout>
      <ScrollMemory />
      <VenturesPage initialGroups={initialGroupsPlain} />
    </AppLayout>
  );
}
