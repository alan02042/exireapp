// src/app/explore/page.tsx
/* eslint-disable tailwindcss/classnames-order */
import { cookies, headers } from 'next/headers';
import { unstable_noStore as noStore } from 'next/cache';
import Link from 'next/link';
import { Bookmark, Compass, Info } from 'lucide-react';
import { PostEventButton } from '@/components/explore/PostEventButton';
import AppLayout from '@/components/layout/AppLayout';
import { getUserProfile } from '@/services/user-service';
import { ExploreClientPage } from '@/components/explore/ExploreClientPage';
import { SavedExploreEventsPopover } from '@/components/explore/SavedExploreEventsPopover';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type SearchParams = {
  state?: string;
  category?: string;
  freePaid?: 'all' | 'free' | 'paid';
  date?: string;
  city?: string;
  cta?: string;
  reason?: string;
};

// Forward inbound cookies to our API route
function cookieHeader(): string | undefined {
  const jar = cookies().getAll();
  if (!jar.length) return undefined;
  return jar.map((c) => `${c.name}=${encodeURIComponent(c.value)}`).join('; ');
}

async function getAuthFacts(): Promise<null | { uid: string; emailVerified: boolean }> {
  try {
    const h = headers();
    const proto = (h.get('x-forwarded-proto') || 'https').split(',')[0].trim();
    const host = (h.get('x-forwarded-host') || h.get('host') || '').split(',')[0].trim();
    const url = `${proto}://${host}/api/auth/session`;

    const res = await fetch(url, {
      method: 'GET',
      headers: { cookie: cookieHeader() ?? '', accept: 'application/json' },
      cache: 'no-store',
      credentials: 'include',
    });

    if (!res.ok) return null;

    // Support both top-level and nested shapes
    const json = await res.json().catch(() => null);
    if (!json) return null;

    const uid = json.uid ?? json.user?.uid ?? null;
    const emailVerified =
      (json.emailVerified ?? json.user?.emailVerified ?? false) === true;

    return uid ? { uid, emailVerified } : null;
  } catch {
    return null;
  }
}

/** Minimal guest profile so child component can render without redirects */
function makeGuestProfile(uid: string | null = null) {
  return {
    id: uid ?? 'guest',
    name: 'Guest',
    state: '',
    city: '',
    country: '',
    location: '',
    isProfileComplete: false,
    // add any other optional fields your UserProfile type tolerates
  } as any; // keep types happy without changing ExploreClientPage props
}

export default async function ExplorePage({ searchParams }: { searchParams: SearchParams }) {
  noStore();

  // 1) Try to get session facts; allow null (guest)
  const facts = await getAuthFacts();
  const uid = facts?.uid ?? null;
  const _emailVerified = facts?.emailVerified ?? false; // currently unused, keep underscored

  // 2) Try to load profile if signed in; otherwise use guest
  const profile =
    uid ? (await getUserProfile(uid)) ?? makeGuestProfile(uid) : makeGuestProfile(null);

  // 3) Compute state filter (URL > profile > empty)
  const { cta = '', reason = '' } = (searchParams ?? {}) as any;
  const stateFilter = searchParams?.state || (profile?.state ?? '') || '';

  return (
    <AppLayout>
      <div className="sr-only">Explore</div>
      <div className="py-8">
        <div className="mx-auto max-w-2xl px-4 pt-2 pb-8 space-y-6 md:pt-8">
          {/* Header */}
          <header className="text-center">
           <h1 className="hidden md:flex items-center justify-center mb-2 text-3xl md:text-4xl font-headline font-bold">

              <Compass className="mr-3 size-8 text-primary" />
              Explore
            </h1>
            <p className="text-lg text-muted-foreground">
              See what&apos;s happening around your city.
            </p>

            {/* Actions */}
            <div className="mt-4 flex items-center justify-center gap-3">
              {/* Desktop+ (md and up): /explore/saved page */}
              <Link
                href="/explore/saved"
                className="hidden md:inline-flex items-center rounded-md border px-3 py-2 text-sm hover:bg-accent"
              >
                <span className="sr-only">Open saved</span>
                <Bookmark className="mr-2 size-4" />
                Saved
              </Link>

              {/* Mobile-only (below md): inline popover */}
              <div className="md:hidden">
                <SavedExploreEventsPopover />
              </div>

              {/* Always show */}
              <PostEventButton />
            </div>

            {/* Gentle notice (server-side conditional; no client state) */}
            {reason && (
              <div className="flex items-start mt-4 gap-2 rounded-md border p-3 bg-muted/40 text-sm">
                <Info className="mt-0.5 size-4 text-primary" />
                <div className="flex-1">
                  {reason === 'needs_verification' ? (
                    <>
                      You’ll need a verified business account before posting. Use{' '}
                      <span className="font-medium">Post an event</span> to start
                      verification or create a business account.
                    </>
                  ) : (
                    <>
                      Use the <span className="font-medium">Post an event</span> button
                      to get started.
                    </>
                  )}
                </div>
              </div>
            )}
          </header>

          {/* Content */}
          <ExploreClientPage
            initialEvents={[]}
            initialGroups={[]}
            initialStateFilter={stateFilter}
            initialUserProfile={profile}
            initialCtaIntent={cta}
            initialReason={reason}
          />
        </div>
      </div>
    </AppLayout>
  );
}
