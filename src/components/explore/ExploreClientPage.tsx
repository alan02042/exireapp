// src/components/explore/ExploreClientPage.tsx
'use client';

import React, { useEffect, useMemo, useRef } from 'react';

import { ExploreEventCard } from './ExploreEventCard';
import { ExploreFilters } from './ExploreFilters';
import type { Event } from '@/types/event';
import type { Group } from '@/types/group';
import type { UserProfile } from '@/types/user';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Loader2 } from 'lucide-react';
import { useInfiniteExplore } from '@/hooks/use-infinite-explore';

import type { ComponentProps } from 'react';

type CardEvent = ComponentProps<typeof ExploreEventCard>['event'];

function toCardEvent(e: Event): CardEvent {
  return {
    ...e,
    organizerUid: e.organizerUid ?? undefined,
    organizerId: e.organizerId ?? undefined,
    businessUid: (e as any).businessUid ?? undefined,

    // Optional presentation fields — normalize null → undefined
    eventDate: (e as any).eventDate ?? undefined,
    eventTime: (e as any).eventTime ?? undefined,
    city: (e as any).city ?? undefined,
    state: (e as any).state ?? undefined,
    country: (e as any).country ?? undefined,
    venue: (e as any).venue ?? undefined,

    sponsored: (e as any).sponsored ?? undefined,
    isFree: (e as any).isFree ?? undefined,
    priceMin: (e as any).priceMin ?? (e as any).priceFrom ?? undefined,
    ticketUrl: (e as any).ticketUrl ?? undefined,
    websiteUrl: (e as any).websiteUrl ?? undefined,
    socials: (e as any).socials ?? undefined,

    activityType: (e as any).activityType ?? undefined,
    tags: (e as any).tags ?? undefined,

    likesCount: (e as any).likesCount ?? undefined,
    commentsCount: (e as any).commentsCount ?? undefined,
    viewerHasLiked: (e as any).viewerHasLiked ?? undefined,
  };
}

interface ExploreClientPageProps {
  initialEvents: Event[];
  initialGroups: Group[];
  initialStateFilter: string;
  initialUserProfile: UserProfile;
  initialCtaIntent?: string;
  initialReason?: string;
}

export function ExploreClientPage({
  initialEvents: _unused1,
  initialGroups: _unused2,
  initialStateFilter,
  initialUserProfile,
  initialCtaIntent: _initialCtaIntent,
  initialReason: _initialReason,
}: ExploreClientPageProps) {
  /* --------------------------------- Filter -------------------------------- */

  const stateForFeed = initialStateFilter || initialUserProfile.state || '';

  /* ---------------------------- Infinite Explore ---------------------------- */
  const { items, isLoading, hasMore, loadMore, error } = useInfiniteExplore({
    state: stateForFeed,
    limit: 20,
  });

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node) return;
    const io = new IntersectionObserver(
      (entries) => {
        const first = entries[0];
        if (first.isIntersecting && hasMore && !isLoading) {
          void loadMore();
        }
      },
      { rootMargin: '600px' }
    );
    io.observe(node);
    return () => io.disconnect();
  }, [hasMore, isLoading, loadMore]);

  return (
    <div className="py-1 space-y-10">
      <ExploreFilters />

      {/* Upcoming Events (infinite) */}
      <section>
        {!stateForFeed ? (
          <p className="text-muted-foreground">Set your state in your profile to see events.</p>
        ) : error ? (
          <p className="text-destructive">Failed to load events: {String(error)}</p>
        ) : items.length === 0 && isLoading ? (
          <div className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
            Loading events…
          </div>
        ) : items.length === 0 ? (
          <p className="text-muted-foreground">No events found for this filter.</p>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6">
              {items.map((e) => (
                <ExploreEventCard key={e.id} event={toCardEvent(e)} />
              ))}
            </div>

            {/* Manual load more (fallback) */}
            <div className="flex justify-center mt-6">
              {isLoading ? (
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Loader2 className="h-5 w-5 animate-spin" />
                  Loading more…
                </div>
              ) : hasMore ? (
                <Button variant="outline" onClick={() => loadMore()}>
                  Load more
                </Button>
              ) : (
                <p className="text-muted-foreground text-sm">You’ve reached the end.</p>
              )}
            </div>

            {/* Infinite scroll sentinel */}
            <div ref={sentinelRef} className="h-1" />
          </>
        )}
      </section>
    </div>
  );
}
