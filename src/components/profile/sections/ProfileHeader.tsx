// src/components/profile/sections/ProfileHeader.tsx
'use client';

import { cn } from '@/lib/utils';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { VerifiedBadge } from '@/components/profile/VerifiedBadge';
import { MapPin } from 'lucide-react';
import { Icons } from '@/components/ui/icons';
import { formatCompactNumber } from '@/lib/formatters/profile';

export type ProfileType = 'business' | 'personal';

type BusinessStats = { events: number; community: number; reach: number; memories: number };
type PersonalStats = { squads: number; ventures: number; events: number; memories: number };

export type ProfileHeaderProps = {
  avatarUrl: string | null;
  name: string;
  handle: string; // without @ please; we’ll add it
  isVerifiedBusiness: boolean;

  // followers
  followersCount?: number; // we’ll render the compact pill even if 0

  // compact stats to show under the handle
  statsVariant: ProfileType;
  stats: BusinessStats | PersonalStats;

  // below avatar + main column
  bio?: string | null;
  city?: string | null;
  state?: string | null;

  socialLinks?: {
    instagram?: string | null;
    facebook?: string | null;
    x?: string | null;
    linkedin?: string | null;
  };

  className?: string;
};

function MiniStat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="min-w-[48px]">
      <div className="leading-none text-sm font-semibold">{value}</div>
      <div className="leading-tight text-[11px] text-muted-foreground">{label}</div>
    </div>
  );
}

export function ProfileHeader({
  avatarUrl,
  name,
  handle,
  isVerifiedBusiness,
  followersCount = 0,
  statsVariant,
  stats,
  bio,
  city,
  state,
  socialLinks,
  className,
}: ProfileHeaderProps) {
  // follower pill text
  const followerPill = `${formatCompactNumber(followersCount)} followers`;

  // shape stats list (lowercase labels, stacked)
  const statItems =
    statsVariant === 'business'
      ? [
          { label: 'events', value: formatCompactNumber((stats as BusinessStats).events ?? 0) },
          { label: 'community', value: formatCompactNumber((stats as BusinessStats).community ?? 0) },
          { label: 'reach', value: formatCompactNumber((stats as BusinessStats).reach ?? 0) },
          { label: 'memories', value: formatCompactNumber((stats as BusinessStats).memories ?? 0) },
        ]
      : [
          { label: 'squads', value: formatCompactNumber((stats as PersonalStats).squads ?? 0) },
          { label: 'ventures', value: formatCompactNumber((stats as PersonalStats).ventures ?? 0) },
          { label: 'events', value: formatCompactNumber((stats as PersonalStats).events ?? 0) },
          { label: 'memories', value: formatCompactNumber((stats as PersonalStats).memories ?? 0) },
        ];

  const cityState = [city, state].filter(Boolean).join(', ') || '';

  return (
    <>
      {/* Top row: avatar + main column */}
      <header className={cn('flex gap-2', className)}>
        {/* Avatar (smaller) */}
        <div className="pt-2">
          <UserAvatar
            user={{ name, avatarUrl: avatarUrl ?? null, photoURL: avatarUrl ?? null }}
            size="xl"
            shape="soft"
            className="shadow border"
          />
        </div>

        {/* Main column */}
        <div className="flex-1 min-w-0">
          {/* Name + verified + follower pill */}
          <div className="flex items-center flex-wrap gap-2">
            <h1 className="text-lg md:text-m font-bold font-headline">{name}</h1>
            {isVerifiedBusiness && <VerifiedBadge />}
            <span
              className="
                inline-flex items-center rounded-full
                bg-primary text-primary-foreground
                px-2 py-0.5 text-[11px] font-semibold leading-none
              "
            >
              {followerPill}
            </span>
          </div>

          {/* handle */}
          <p className="text-sm text-muted-foreground">@{handle}</p>

          {/* stats row directly under handle (tight, left-aligned, no borders) */}
          <div className="mt-1.5 flex justify-between text-sm">
            {statItems.map((s) => (
              <MiniStat key={s.label} label={s.label} value={s.value} />
            ))}
          </div>
        </div>
      </header>

      {/* Below the whole header (under avatar + main column) */}
      {/* bio / description */}
      <p className="mt-2 text-sm text-muted-foreground">
        {bio?.trim() ? (
          bio
        ) : (
          <span className="italic">Tell us about yourself — no bio yet.</span>
        )}
      </p>

      {/* location: city, state only */}
      {cityState && (
        <div className="mt-[2px] flex items-center text-sm text-muted-foreground">
          <MapPin className="mr-1.5 h-4 w-4" />
          {cityState}
        </div>
      )}
    </>
  );
}
