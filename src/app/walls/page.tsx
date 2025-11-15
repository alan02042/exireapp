// src/app/walls/page.tsx
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { adminAuth } from '@/lib/firebase-admin';
import { getUserProfile, getUserIdByUid } from '@/services/user-service';
import { getWallCategories } from '@/services/wall-service';
import { WallsClientPage } from '@/components/walls/WallsClientPage';
import { ScrollMemory } from '@/components/nav/useScrollMemory';
import type { UserProfile } from '@/types/user';
import type { WallCategory } from '@/types/wall';
import { toSerializable } from '@/lib/serialize';
import { isProfileComplete } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function WallsPage() {
  // 1) Require a valid session cookie (support prod + dev names)
  const jar = cookies();
  const session = jar.get('session')?.value ?? jar.get('__Host-session')?.value;

  const loginWithNext = '/auth/login?next=/walls';
  if (!session) redirect(loginWithNext);

  // 2) Verify session → get uid & email verification
  if (!adminAuth) redirect(loginWithNext);

  let uid = '';
  let emailVerified = false;
  try {
    const decoded = await adminAuth.verifySessionCookie(session, true);
    uid = decoded.uid;
    emailVerified = !!decoded.email_verified;
    if (!uid) redirect(loginWithNext);
  } catch (err) {
    console.error('[walls] verifySessionCookie failed:', err);
    redirect(loginWithNext);
  }

  // (Safety) Cookies are minted only after verification, but double-check.
  if (!emailVerified) redirect('/auth/verify-email');

  // 3) Map uid → canonical userId (doc id)
  let userId: string | null = null;
  try {
    userId = (await getUserIdByUid(uid)) ?? uid;
  } catch (e) {
    console.warn('[walls] getUserIdByUid error, falling back to uid:', e);
    userId = uid;
  }
  if (!userId) redirect(loginWithNext);

  // 4) Fetch profile + categories in parallel
  let currentUser: UserProfile | null = null;
  let wallCategories: WallCategory[] = [];
  try {
    const [u, cats] = await Promise.all([
      getUserProfile(userId),
      getWallCategories(),
    ]);
    currentUser = u;
    wallCategories = cats;
  } catch (err) {
    console.error('[walls] Parallel fetch error (user/categories):', err);
    redirect(loginWithNext);
  }

  // 5) Authoritative server decision: missing OR incomplete profile → create-profile (preserve intent)
  if (!currentUser || !isProfileComplete(currentUser)) {
    redirect('/auth/create-profile?next=/walls');
  }

  // Ensure canonical id is present on the object passed down
  if (!('id' in currentUser)) {
    (currentUser as any).id = userId!;
  }

  // 6) Pinned-first ordering (robust typing)
  const pinnedWallSlugs: string[] = Array.isArray(currentUser.pinnedWallSlugs)
    ? currentUser.pinnedWallSlugs.filter(
        (s: unknown): s is string => typeof s === 'string'
      )
    : [];
  const pinnedSet = new Set(pinnedWallSlugs);

  const orderedCategories = [
    ...wallCategories.filter((c) => pinnedSet.has(c.slug)),
    ...wallCategories.filter((c) => !pinnedSet.has(c.slug)),
  ];

  // 7) Serialize before sending to client components
  const safeUser = toSerializable(currentUser);
  const safeCategories = toSerializable(orderedCategories);

  return (
    <>
      <ScrollMemory />
      <WallsClientPage
        currentUser={safeUser}
        initialWallCategories={safeCategories}
      />
    </>
  );
}
