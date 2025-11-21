// src/app/feed/page.tsx
/* eslint-disable tailwindcss/classnames-order */
import { toSerializable } from '@/lib/serialize';
import AppLayout from '@/components/layout/AppLayout';
import type { Post } from '@/types/post';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { Info } from 'lucide-react';
import { PostModalRouter } from '@/components/feed/PostModalRouter';
import { adminAuth } from '@/lib/firebase-admin';
import { getUserProfile, getUserIdByUid } from '@/services/user-service';
import { fetchPostsWithPagination } from '@/services/post-service';
import { ActivityFeed } from '@/components/feed/ActivityFeed';
import { CreatePostForm } from '@/components/feed/CreatePostForm';
import { Card } from '@/components/ui/card';
import { ScrollMemory } from '@/components/nav/useScrollMemory';
import { isProfileComplete } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic'; // SSR per request

function readSessionCookie(): string | null {
  const jar = cookies();
  // Accept multiple names to match api/auth/session route + migrations
  return (
    jar.get(process.env.SESSION_COOKIE_NAME || '')?.value ??
    jar.get('__Host-session')?.value ??
    jar.get('session')?.value ??
    jar.get('__session')?.value ??
    null
  );
}

export default async function FeedPage() {
  // 1) Require a session cookie (support prod + dev names)
  const session = readSessionCookie();
  if (!session) redirect('/auth/login');

  // 2) Verify session (revocation-aware)
  let uid: string | null = null;
  let emailVerified = false;

  try {
    const claims = await adminAuth.verifySessionCookie(session, true);
    uid = claims.uid;
    // Firebase can expose email verification under either field
    const any = claims as any;
    emailVerified = Boolean(any.email_verified ?? claims.email_verified);
  } catch (err) {
    console.error('[feed] Session verify error:', err);
    redirect('/auth/login');
  }

  // (Safety) Shouldn't happen because session is minted only after verification.
  if (!emailVerified) redirect('/auth/verify-email');

  // 3) Map uid → canonical Firestore userId (doc id)
  let userId: string | null = null;
  try {
    userId = uid ? (await getUserIdByUid(uid)) ?? uid : null;
  } catch (e) {
    console.warn('[feed] getUserIdByUid error, falling back to uid:', e);
    userId = uid ?? null;
  }
  if (!userId) redirect('/auth/login');

  // 4) Load the user profile by canonical id
  let profile: any = null;
  try {
    profile = await getUserProfile(userId!);
  } catch (e) {
    console.error('[feed] getUserProfile error:', e);
  }

  // 🔐 Authoritative server decision:
  // If profile is missing OR incomplete, always send to create-profile with intent to return to /feed.
  if (!profile || !isProfileComplete(profile)) {
    redirect('/auth/create-profile?next=/feed');
  }

  // 5) Compute feed filters
  const country: string = typeof profile.country === 'string' ? profile.country : '';
  const blockedUserIds: string[] = Array.isArray(profile.blockedUserIds)
    ? profile.blockedUserIds.filter((x: unknown): x is string => typeof x === 'string')
    : [];

  // 6) Seed posts
  let initialPosts: Post[] = [];
  try {
    const result = await fetchPostsWithPagination(blockedUserIds, null);
    initialPosts = result.posts;
  } catch (e) {
    console.error('[feed] Failed to fetch initial posts:', e);
  }

  // 7) Make server-fetched objects plain before passing to client components
  const safeProfile = toSerializable(profile);
  const safePosts = toSerializable(initialPosts);

  return (
    <AppLayout currentUserCountry={country}>
      <PostModalRouter />
      <ScrollMemory />

      <div className="sr-only">Feed</div>

      <div className="py-8">
        <div className="max-w-2xl mx-auto space-y-6 px-4 py-8">
          {/* Desktop-only top composer card */}
          <div className="hidden md:block">
            <Card className="shadow-lg rounded-xl overflow-hidden">
              <CreatePostForm currentUser={safeProfile} />
            </Card>
          </div>

          {country && (
            <div className="hidden md:flex text-xs text-muted-foreground items-center justify-center mt-4 mb-2">
              <Info className="size-3 mr-1.5 text-primary shrink-0" />
              <span>Showing posts from {country}.</span>
            </div>
          )}

          <ActivityFeed
            initialPosts={safePosts}
            countryFilter={country}
            blockedUserIds={blockedUserIds}
          />
        </div>
      </div>
    </AppLayout>
  );
}
