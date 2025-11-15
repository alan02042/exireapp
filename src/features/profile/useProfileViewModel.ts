// src/features/profile/useProfileViewModel.ts
'use client';

import { useMemo } from 'react';
import { format } from 'date-fns';
import type { Group } from '@/types/group';
import type { Post } from '@/types/post';
import type { UserProfile } from '@/types/user';
import type { ProfileType, ProfileViewMode, ProfileStats } from '@/types/profile';
import { useAuth } from '@/lib/auth';

function toDateSafe(v: any): Date | null {
  try {
    if (v?.toDate) return v.toDate();
    if (v instanceof Date) return v;
    if (typeof v === 'string' || typeof v === 'number') {
      const d = new Date(v);
      return Number.isNaN(d.getTime()) ? null : d;
    }
  } catch {}
  return null;
}

export function useProfileViewModel(
  user: UserProfile,
  upcoming: Group[],
  posts: Post[],
  opts?: { followersCount?: number }
) {
  const { currentUser } = useAuth();

  const viewMode: ProfileViewMode =
    currentUser?.id && user?.id && currentUser.id === user.id ? 'self' : 'other';
  const profileType: ProfileType = user.isBusiness ? 'business' : 'personal';

  const stats: ProfileStats = useMemo(() => {
    const squads = upcoming.filter((g) => g.isRecurring).length;
    const ventures = upcoming.filter((g) => !g.isRecurring).length;
    const events = ventures; // treat ventures as events for now
    const memories = posts.length;
    return user.isBusiness
      ? {
          events,
          reach: user.reachCount ?? 0,
          community: user.communityCount ?? 0,
          memories,
        }
      : {
          squads,
          ventures,
          events,
          memories,
        };
  }, [upcoming, posts, user]);

  const upcomingCompact = useMemo(
    () =>
      upcoming
        .slice(0, 5)
        .map((g) => {
          const d = toDateSafe(g.eventDate);
          return {
            id: g.id,
            name: g.name,
            dateLabel: d ? format(d, 'EEE, MMM d, yyyy') : 'Date TBD',
            timeLabel: g.eventTime || undefined,
            href: g.isRecurring ? `/squads/${g.id}` : `/ventures/${g.id}`,
          };
        }),
    [upcoming]
  );

  const memoriesCompact = useMemo(
    () =>
      posts.slice(0, 9).map((p) => ({
        id: p.id,
        thumbUrl: p.imageUrl ?? null,
      })),
    [posts]
  );

  const followersCount = opts?.followersCount ?? (user.followersCount ?? 0);

  return { viewMode, profileType, stats, upcomingCompact, memoriesCompact, followersCount };
}
