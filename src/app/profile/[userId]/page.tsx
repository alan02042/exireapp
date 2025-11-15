// src/app/profile/[userId]/page.tsx
import AppLayout from '@/components/layout/AppLayout';
import { UserProfile } from '@/components/profile/UserProfile';
import { getUserProfile } from '@/services/user-service';
import { getGroupsForUser } from '@/services/group-service';
import { getUserPosts } from '@/services/post-service';
import { notFound } from 'next/navigation';
import { toSerializable } from '@/lib/serialize';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface ProfilePageProps {
  params: { userId: string }; // canonical Firestore doc id (may differ from Firebase Auth uid)
}

/** Coerce common timestamp shapes → Date */
function toDate(x: unknown): Date | null {
  try {
    // Firestore Timestamp
    // @ts-expect-error duck-typing
    if (x?.toDate && typeof x.toDate === 'function') return x.toDate();
    if (x instanceof Date) return x;
    if (typeof x === 'number') return new Date(x);
    if (typeof x === 'string') {
      const d = new Date(x);
      return isNaN(d.getTime()) ? null : d;
    }
  } catch {}
  return null;
}

export default async function ProfilePage({ params }: ProfilePageProps) {
  // 0) Normalize param
  const requestedId = decodeURIComponent(params.userId || '').trim();
  if (!requestedId) notFound();

  // 1) Load profile (server-only)
  let user: any | null = null;
  try {
    user = await getUserProfile(requestedId);
  } catch {
    user = null;
  }
  if (!user) notFound();

  // Canonical id (hydrateProfile ensures this)
  const id = (user as any).id ?? requestedId;

  // 2) Fetch related data in parallel — failures should not 500 the page
  const [groupsRes, postsRes] = await Promise.allSettled([
    getGroupsForUser(id),
    getUserPosts(id),
  ]);

  const userGroups = groupsRes.status === 'fulfilled' ? groupsRes.value ?? [] : [];
  const userPosts = postsRes.status === 'fulfilled' ? postsRes.value ?? [] : [];

  // 3) Upcoming, non-recurring events organized by this user
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 1); // “yesterday” grace

  const upcomingEvents = (userGroups as any[])
    .filter((event) => {
      if (!event) return false;
      if (event.isRecurring) return false;
      if ((event.organizerId ?? '') !== id) return false;
      const d = toDate(event.eventDate);
      return !!d && d >= cutoff;
    })
    .sort((a, b) => {
      const ad = toDate(a?.eventDate)?.getTime() ?? 0;
      const bd = toDate(b?.eventDate)?.getTime() ?? 0;
      return ad - bd;
    });

  // 4) Serialize for client components (new sections consume these)
  const safeUser = toSerializable(user);
  const safeUpcoming = toSerializable(upcomingEvents);
  const safePosts = toSerializable(userPosts);

  return (
    <AppLayout>
      <UserProfile
        // Header + stats row + action bar consume initialUser
        initialUser={safeUser}
        // “Upcoming events” / “Going soon” list consumes initialUpcomingEvents
        initialUpcomingEvents={safeUpcoming}
        // “Memories” grid consumes initialPosts (thumbnails)
        initialPosts={safePosts}
      />
    </AppLayout>
  );
}
