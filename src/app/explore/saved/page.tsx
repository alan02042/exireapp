// src/app/explore/saved/page.tsx
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import AppLayout from '@/components/layout/AppLayout';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { ExploreEventCard } from '@/components/explore/ExploreEventCard';
import { Button } from '@/components/ui/button';
import { Bookmark, Compass } from 'lucide-react';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type SavedRow = {
  id: string;                 // saved doc id (usually eventId)
  eventId: string;            // reference to /events/{eventId}
  savedAt?: any;              // Timestamp/ISO/etc.
  // optional snapshot fields if you choose to denormalize
  snapshot?: Record<string, any> | null;
};

export default async function SavedExplorePage() {
  // 1) Require a session cookie
  const session = cookies().get('session')?.value;
  if (!session) redirect('/auth/login');

  // 2) Verify cookie (revocation-aware)
  const claims = await adminAuth.verifySessionCookie(session, true).catch(() => null);
  if (!claims) redirect('/auth/login');

  const uid = claims.uid;

  // 3) Read saved rows: /users/{uid}/savedExploreEvents
  const savedRef = adminDb
    .collection('users')
    .doc(uid)
    .collection('savedExploreEvents');

  // newest saved first
  const savedSnap = await savedRef.orderBy('savedAt', 'desc').get();

  const savedRows: SavedRow[] = savedSnap.docs.map((d) => {
    const data = d.data() || {};
    return {
      id: d.id,
      eventId: String(data.eventId || d.id),
      savedAt: data.savedAt ?? null,
      snapshot: data.snapshot ?? null,
    };
  });

  // 4) If nothing saved, render empty state
  if (savedRows.length === 0) {
    return (
      <AppLayout>
        <header className="mb-8 text-center">
          <h1 className="text-3xl md:text-4xl font-bold font-headline mb-2 flex items-center justify-center">
            <Bookmark className="w-8 h-8 mr-3 text-primary" />
            Saved Events
          </h1>
          <p className="text-lg text-muted-foreground">
            You haven&apos;t saved any events yet.
          </p>
        </header>

        <div className="flex justify-center">
          <Button asChild>
            <Link href="/explore">
              <Compass className="mr-2 h-4 w-4" />
              Explore events
            </Link>
          </Button>
        </div>
      </AppLayout>
    );
  }

  // 5) Try to load the referenced /events/{eventId} docs in batch
  //    If a row includes `snapshot`, we’ll prefer that as a fallback.
  const eventRefs = savedRows.map((r) => adminDb.collection('events').doc(r.eventId));
  const eventSnaps = await adminDb.getAll(...eventRefs);

  // eventId -> data
  const eventMap = new Map<string, any>();
  for (const snap of eventSnaps) {
    if (snap.exists) {
      eventMap.set(snap.id, { id: snap.id, ...snap.data() });
    }
  }

  const items = savedRows.map((row) => {
    const fromLive = eventMap.get(row.eventId);
    const fromSnapshot = row.snapshot
      ? { id: row.eventId, ...row.snapshot }
      : null;

    // Prefer the live event doc; fall back to snapshot; last resort a minimal stub
    const event = fromLive || fromSnapshot || {
      id: row.eventId,
      name: 'Event no longer available',
      description: 'This event could not be found.',
      imageUrl: '',
      attendees: [],
      location: '',
      date: '',
    };

    return { row, event };
  });

  return (
    <AppLayout>
      <header className="mb-8 text-center">
        <h1 className="text-3xl md:text-4xl font-bold font-headline mb-2 flex items-center justify-center">
          <Bookmark className="w-8 h-8 mr-3 text-primary" />
          Saved Events
        </h1>
        <p className="text-lg text-muted-foreground">
          Your bookmarked items from Explore.
        </p>
      </header>

      <section>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6">
          {items.map(({ row, event }) => (
            <ExploreEventCard key={row.id} event={event} />
          ))}
        </div>

        <div className="mt-10 flex justify-center">
          <Button variant="outline" asChild>
            <Link href="/explore">
              <Compass className="mr-2 h-4 w-4" />
              Back to Explore
            </Link>
          </Button>
        </div>
      </section>
    </AppLayout>
  );
}
