// src/components/profile/UserProfile.tsx
'use client';

import * as React from 'react';
import { useMemo, useState } from 'react';
import { useAuth } from '@/lib/auth';
import type { Group } from '@/types/group';
import type { Post } from '@/types/post';
import type { UserProfile as UserDoc } from '@/types/user';
import { ProfileHeader } from './sections/ProfileHeader';
import { ProfileActionBar } from './sections/ProfileActionBar';
import { ProfileUpcomingList, type CompactUpcomingEvent } from './sections/ProfileUpcomingList';
import { ProfileMemoriesGrid } from './sections/ProfileMemoriesGrid';
import { Icons } from '@/components/ui/icons';
import { SeparatorLine } from "@/components/ui/SeparatorLine";
import { Card, CardContent } from '@/components/ui/card';

interface UserProfileProps {
  initialUser: UserDoc;
  initialUpcomingEvents: Group[]; // hosted upcoming (business) / going soon (personal)
  initialPosts: Post[];           // raw posts – we'll shape to 3x3 grid items
}

type ProfileViewMode = 'self' | 'other';
type ProfileType = 'business' | 'personal';

/* ----------------------------------------
 * local helpers
 * --------------------------------------*/

function formatLocation(g: any): string | undefined {
  const city = g.city ?? g.location?.city ?? g.venueCity;
  const state = g.state ?? g.location?.state ?? g.venueState;
  const country = g.country ?? g.location?.country ?? g.venueCountry;
  const parts = [city, state || country].filter(Boolean);
  return parts.length ? parts.join(', ') : undefined;
}

function num(n: unknown, fallback = 0): number {
  const x = typeof n === 'string' ? Number(n) : (n as number);
  return Number.isFinite(x) ? (x as number) : fallback;
}

function toJSDate(v: unknown): Date | null {
  const maybe = v as any;

  // Firestore Timestamp (.toDate)
  if (maybe && typeof maybe === 'object' && typeof maybe.toDate === 'function') {
    try { return maybe.toDate(); } catch {}
  }

  if (v instanceof Date) return v;
  if (typeof v === 'number') return new Date(v);
  if (typeof v === 'string') {
    const d = new Date(v);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function formatDateLabel(d: Date | null): string | undefined {
  if (!d) return undefined;
  try {
    return d.toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return d.toDateString();
  }
}
function formatTimeLabel(d: Date | null): string | undefined {
  if (!d) return undefined;
  try {
    return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  } catch {
    return undefined;
  }
}

// Add these helpers above your useMemo (near the other helpers)
function to24h(t?: string | null) {
  if (!t) return undefined;
  const s = t.trim();
  const m24 = s.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (m24) return `${m24[1].padStart(2,"0")}:${m24[2]}`;
  const m12 = s.match(/^(\d{1,2}):([0-5]\d)\s*([ap]m)$/i);
  if (!m12) return undefined;
  let h = parseInt(m12[1], 10) % 12;
  if (m12[3].toLowerCase() === 'pm') h += 12;
  return `${String(h).padStart(2,"0")}:${m12[2]}`;
}

// Build a Date from eventDate and (optionally) eventTime
function buildEventDateTime(g: any): Date | null {
  const v = (g as any).eventDate;
  const applyTime = (d: Date) => {
    const t = to24h((g as any).eventTime);
    if (t) { const [hh, mm] = t.split(':').map(Number); d.setHours(hh, mm, 0, 0); }
    return d;
  };

  // Firestore Timestamp object with toDate()
  if (v && typeof v === 'object' && typeof v.toDate === 'function') {
    try { return applyTime(v.toDate()); } catch {}
  }
  // Duck-typed Firestore plain object {seconds, nanoseconds} or {_seconds}
  if (v && typeof v === 'object' && (typeof v.seconds === 'number' || typeof v._seconds === 'number')) {
    const secs = (v.seconds ?? v._seconds) as number;
    return applyTime(new Date(secs * 1000));
  }
  // Number (millis)
  if (typeof v === 'number' && Number.isFinite(v)) return applyTime(new Date(v));
  // Date
  if (v instanceof Date && !isNaN(v.getTime())) return applyTime(new Date(v));
  // String (ISO or YYYY-MM-DD)
  if (typeof v === 'string') {
    // If date-only string, add eventTime when present
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
      const t = to24h((g as any).eventTime) ?? '00:00';
      return new Date(`${v}T${t}:00`);
    }
    const d = new Date(v);
    return isNaN(d.getTime()) ? null : applyTime(d);
  }
  return null;
}

/* ----------------------------------------
 * component
 * --------------------------------------*/
export function UserProfile({
  initialUser,
  initialUpcomingEvents,
  initialPosts,
}: UserProfileProps) {
  const { currentUser, loading: authLoading } = useAuth();
  const [user] = useState(initialUser);
  const social = user?.socialLinks ?? {};
  const hasSocials =
    !!social.instagram || !!social.facebook || !!social.x || !!social.linkedin;
  const [upcoming] = useState(initialUpcomingEvents);
  const [posts] = useState(initialPosts);

  const viewerId = currentUser?.id ?? currentUser?.uid ?? null;
  const profileId = user?.id ?? user?.uid ?? null;

  const viewMode: ProfileViewMode =
    viewerId && profileId && viewerId === profileId ? 'self' : 'other';
  const profileType: ProfileType = user?.isBusiness ? 'business' : 'personal';

  // ------- stats prepared for ProfileHeader -------
  const followersCount = num((user as any)?.followersCount);
  const memoriesCount = num((user as any)?.memoriesCount ?? posts?.length ?? 0);
  const statsVariant: 'business' | 'personal' =
  profileType === 'business' ? 'business' : 'personal';
  const statsObj =
    statsVariant === 'business'
      ? {
          events: num((user as any)?.eventsCount),
          reach: num((user as any)?.reachCount),
          community: num((user as any)?.communityCount),
          memories: memoriesCount,
        }
      : {
          squads: num((user as any)?.squadsCount),
          ventures: num((user as any)?.venturesCount),
          events: num((user as any)?.eventsCount),
          memories: memoriesCount,
        };

  // ------- action bar model -------
  const actionModel =
    viewMode === 'self'
      ? profileType === 'business'
        ? { primary: { kind: 'edit-profile' as const }, secondary: { kind: 'create-event' as const } }
        : { primary: { kind: 'edit-profile' as const }, secondary: { kind: 'manage' as const } }
      : { primary: { kind: 'message' as const }, secondary: { kind: 'follow' as const } };

  // ------- shape upcoming events for the list -------
  const upcomingItems: CompactUpcomingEvent[] = useMemo(() => {
    return (upcoming || []).map((g) => {
      const d = buildEventDateTime(g);
  
      const isRecurring = !!(g as any).isRecurring;
      const groupType = (g as any).groupType as 'squad' | 'venture' | undefined;
      const kind: 'squad' | 'venture' | 'event' =
        groupType === 'squad' || isRecurring ? 'squad'
        : groupType === 'venture' ? 'venture'
        : 'venture';
  
      const href =
        kind === 'squad'   ? `/squads/${g.id}` :
        kind === 'venture' ? `/ventures/${g.id}` :
                             `/events/${g.id}`;
  
      const ctaHref = (g as any).ticketUrl ?? null;
  
      return {
        id: g.id,
        kind,
        name: (g as any).name ?? (g as any).title ?? 'Untitled',
        dateLabel: formatDateLabel(d),   // ✅ now defined
        timeLabel: formatTimeLabel(d),   // ✅ now defined if eventTime exists
        locationLabel: formatLocation(g),
        href,
        ...(ctaHref ? { ctaHref, ctaLabel: 'Get Tickets' } : {}),
      };
    });
  }, [upcoming]);  

  // ------- map posts → 3x3 grid items -------
  const memoryItems = useMemo(
    () =>
      (posts || [])
        .filter((p) => !!p.imageUrl)
        .slice(0, 9)
        .map((p) => ({ id: p.id, thumbUrl: p.imageUrl as string })),
    [posts]
  );

  // Loading guard
  if (authLoading && !user) {
    return (
      <div className="container mx-auto max-w-2xl px-4 py-8">
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            Loading profile…
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="container mx-auto max-w-2xl px-2 py-4 space-y-2">
      {/* HEADER: now contains stats, follower pill, bio, city/state */}
      <ProfileHeader
        avatarUrl={user?.avatarUrl ?? user?.photoURL ?? null}
        name={user?.name ?? 'Unknown'}
        handle={user?.handle ?? 'unknown'}
        isVerifiedBusiness={!!user?.isBusiness && !!(user as any)?.isVerifiedBusiness}
        followersCount={followersCount}
        statsVariant={statsVariant}
        stats={statsObj as any}
        bio={typeof (user as any)?.bio === 'string' ? (user as any).bio : null}
        city={user?.city ?? null}
        state={user?.state ?? null}
        socialLinks={user?.socialLinks ?? {}}
      />
  
      {/* ACTIONS (below location) */}
      <div className="mt-[2px] grid grid-cols-2 gap-1 items-start">
        <ProfileActionBar
          viewMode={viewMode}
          profileType={profileType}
          profileUserId={profileId ?? ''}
          model={actionModel}
        />
  
        {/* Right: socials (icons only) */}
        <div className="flex items-center justify-end gap-4 text-muted-foreground">
          {hasSocials && (
            <>
              {social.instagram && (
                <a href={social.instagram} target="_blank" rel="noopener noreferrer nofollow" aria-label="Instagram" className="opacity-90 hover:opacity-100 transition">
                  <Icons.instagram className="h-5 w-5" />
                </a>
              )}
              {social.facebook && (
                <a href={social.facebook} target="_blank" rel="noopener noreferrer nofollow" aria-label="Facebook" className="opacity-90 hover:opacity-100 transition">
                  <Icons.facebook className="h-5 w-5" />
                </a>
              )}
              {social.x && (
                <a href={social.x} target="_blank" rel="noopener noreferrer nofollow" aria-label="X / Twitter" className="opacity-90 hover:opacity-100 transition">
                  <Icons.x className="h-5 w-5" />
                </a>
              )}
              {social.linkedin && (
                <a href={social.linkedin} target="_blank" rel="noopener noreferrer nofollow" aria-label="LinkedIn" className="opacity-90 hover:opacity-100 transition">
                  <Icons.linkedin className="h-5 w-5" />
                </a>
              )}
            </>
          )}
        </div>
      </div>
  
      {/* 🔹 Separator between header & upcoming events */}
      <SeparatorLine className="mt-2 mb-1" />
  
      {/* UPCOMING / GOING SOON */}
      <Card className="mt-0">
        <CardContent className="px-1 pt-1 pb-0">
          <ProfileUpcomingList profileType={profileType} items={upcomingItems} />
        </CardContent>
      </Card>
  
      {/* 🔹 Separator between upcoming and memories */}
      <SeparatorLine />
  
      {/* MEMORIES */}
      <Card>
        <CardContent className="px-2 pt-1">
          <ProfileMemoriesGrid items={memoryItems} />
        </CardContent>
      </Card>
    </div>
  );
}