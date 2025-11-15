// src/components/profile/sections/ProfileStatsRow.tsx
'use client';

import { formatCompactNumber } from '@/lib/formatters/profile';
import type { ProfileType } from '@/types/profile';

type BusinessStats = { events: number; community: number; reach: number; memories: number };
type PersonalStats = { squads: number; ventures: number; events: number; memories: number };

export type ProfileStatsRowProps = {
  variant: ProfileType; // 'business' | 'personal'
  stats: BusinessStats | PersonalStats;
  className?: string;
};

function Item({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="flex items-baseline gap-1">
      <span className="text-sm font-semibold leading-none">{value}</span>
      <span className="text-[11px] lowercase text-muted-foreground leading-none">{label}</span>
    </div>
  );
}

export function ProfileStatsRow({ variant, stats, className }: ProfileStatsRowProps) {
  const items =
    variant === 'business'
      ? [
          { label: 'events', value: formatCompactNumber((stats as BusinessStats).events ?? 0) },
          { label: 'community', value: formatCompactNumber((stats as BusinessStats).community ?? 0) },
          { label: 'reach', value: formatCompactNumber((stats as BusinessStats).reach ?? 0) },
          { label: 'memories', value: formatCompactNumber((stats as BusinessStats).memories ?? 0) },
        ]
      : [
          { label: 'squads', value: formatCompactNumber((stats as any).squads ?? 0) },
          { label: 'ventures', value: formatCompactNumber((stats as any).ventures ?? 0) },
          { label: 'events', value: formatCompactNumber((stats as any).events ?? 0) },
          { label: 'memories', value: formatCompactNumber((stats as any).memories ?? 0) },
        ];

  return (
    <div className={className}>
      {/* left-aligned row, no borders */}
      <div className="flex flex-wrap gap-x-2 gap-y-1">
        {items.map((it) => (
          <Item key={it.label} label={it.label} value={it.value} />
        ))}
      </div>
    </div>
  );
}
