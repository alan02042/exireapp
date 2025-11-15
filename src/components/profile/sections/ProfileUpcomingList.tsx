// src/components/profile/sections/ProfileUpcomingList.tsx
'use client';

import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { MapPin } from 'lucide-react';
import type { ProfileType } from '@/types/profile';

type Kind = 'venture' | 'event' | 'squad';

export type CompactUpcomingEvent = {
  id: string;
  kind: Kind;              // ← NEW: choose icon & semantics
  name: string;
  href?: string;           // internal link to the post
  // Either pass preformatted labels...
  dateLabel?: string;      // e.g. "Nov 30, 2025"
  timeLabel?: string;      // e.g. "7:00 AM"
  locationLabel?: string;  // e.g. "Kananaskis, AB"
  // ...or keep these for future external CTA if you need:
  ctaHref?: string;
  ctaLabel?: string;
};

export type ProfileUpcomingListProps = {
  profileType: ProfileType;
  items: CompactUpcomingEvent[];
  className?: string;
};

export function ProfileUpcomingList({ profileType, items, className }: ProfileUpcomingListProps) {
  const title = profileType === 'business' ? 'Upcoming events' : 'Going soon';

  return (
    <section className={className}>
      <h2 className="text-m font-bold font-headline mb-1">{title}</h2>

      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground italic">Nothing on the calendar yet.</p>
      ) : (
        <ul className="space-y-0.5">
          {items.map((e) => (
            <li
              key={e.id}
              className="
                grid grid-cols-[auto,0.5fr] items-center gap-1
                rounded-2xl border px-3 py-1.5
              "
            >
              {/* Middle: title + meta */}
              <div className="min-w-1 leading-tight">
                {e.href ? (
                  <Link
                    href={e.href}
                    className="font-semibold text-[12px] hover:underline line-clamp-1"
                  >
                    {e.name}
                  </Link>
                ) : (
                  <div className="font-semibold text-[15px] line-clamp-1">{e.name}</div>
                )}

                <div className="mt-0.5 text-xs text-muted-foreground flex flex-wrap items-center gap-x-3">
                  <span className="whitespace-nowrap">
                    {e.dateLabel || 'Date TBD'}
                    {e.timeLabel ? ` at ${e.timeLabel}` : ''}
                  </span>
                  {(e.locationLabel || profileType === 'business') && (
                    <span className="inline-flex items-center gap-1 min-w-0">
                      <MapPin className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{e.locationLabel ?? 'Calgary, AB'}</span>
                    </span>
                  )}
                </div>
              </div>

              {/* Right: CTA */}
              <div className="justify-self-end">
                {e.href && (
                  <Link href={e.href}>
                    <Button size="xs" className="rounded-full px-3">
                      See more
                    </Button>
                  </Link>
                )}
                {/* If you ever need external tickets again:
                {e.ctaHref && (
                  <a href={e.ctaHref} target="_blank" rel="noopener noreferrer">
                    <Button size="xs" className="rounded-full px-3">
                      {e.ctaLabel ?? 'Get Tickets'}
                    </Button>
                  </a>
                )} */}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
