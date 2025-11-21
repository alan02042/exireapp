// src/features/groups/components/GroupList.tsx
'use client';

import Link from 'next/link';
import Image from 'next/image';
import useSWR from 'swr';
import { useSearchParams } from 'next/navigation';
import { type Group } from '@/types/group';
import { Card, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Users,
  Lock,
  Plus,
  Loader2,
  Calendar,
  MapPin,
  Bookmark,
  Share2,
  CircleStar,
  Edit,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/lib/auth';
import { requestToJoinSquadOrVenture, expressInterestInSquad } from '@/services/group-service';
import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

/* ---------------------------- helpers ---------------------------- */

function ReadMore({
  text,
  clamp = 2,
  title,
  hostName,
  hostId,
  mode = 'preview', // 'preview' | 'link-only'
}: {
  text?: string;
  clamp?: number;
  title?: string;
  hostName?: string;
  hostId?: string;
  mode?: 'preview' | 'link-only';
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [deskOpen, setDeskOpen] = useState(false);
  if (!text) return null;

  const clampClass = clamp && clamp > 0 ? `line-clamp-${clamp}` : 'line-clamp-none';
  const isLong = text.trim().length > 0;

  const showInlineTextMobile = mode === 'preview' ? true : mobileOpen;

  return (
    <>
      {showInlineTextMobile && (
        <p className={`text-sm md:hidden ${mobileOpen ? '' : clampClass}`}>
          {text}
        </p>
      )}

      {/* Row with Host (left) + Read description (right) */}
      <div className="flex items-center justify-between">
        {hostName && (
          <div className="text-sm text-muted-foreground">
            Host:{' '}
            {hostId ? (
              <Link
                href={`/profile/${hostId}`}
                className="font-medium text-foreground underline-offset-2 hover:underline"
              >
                {hostName}
              </Link>
            ) : (
              <span className="font-medium text-foreground">{hostName}</span>
            )}
          </div>
        )}

        {isLong && (
          <>
            {/* Mobile: toggle inline */}
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              className="text-sm text-primary underline-offset-0 hover:underline md:hidden"
            >
              {mobileOpen ? 'show less' : 'Read description'}
            </button>

            {/* Desktop: open dialog */}
            <button
              type="button"
              onClick={() => setDeskOpen(true)}
              className="hidden text-sm text-primary underline-offset-0 hover:underline md:inline"
            >
              Read Description
            </button>
          </>
        )}
      </div>

      <Dialog open={deskOpen} onOpenChange={setDeskOpen}>
        <DialogContent className="md:max-w-2xl">
          <DialogHeader>
            {title && <DialogTitle className="font-headline">{title}</DialogTitle>}
            {hostName && (
              <div className="text-sm text-muted-foreground">
                Host: <span className="font-medium text-foreground">{hostName}</span>
              </div>
            )}
          </DialogHeader>
          <div className="prose max-w-none text-sm leading-6">
            {text}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function countInterestedExcludingHost(group: any): number {
  const ids: string[] = Array.isArray(group.interestedUserIds) ? group.interestedUserIds : [];
  if (!group.organizerId) return ids.length;
  return ids.includes(group.organizerId) ? Math.max(0, ids.length - 1) : ids.length;
}

/** Count confirmed going; include organizer. Tries memberIds/members; falls back to memberCount. */
function countGoingIncludingHost(group: any): number {
  const set = new Set<string>();
  if (Array.isArray(group.memberIds)) group.memberIds.forEach((id: string) => set.add(id));
  if (Array.isArray(group.members)) group.members.forEach((m: any) => m?.id && set.add(m.id));
  if (group.organizerId) set.add(group.organizerId);
  if (set.size > 0) return set.size;
  const base =
    typeof group.memberCount === 'number' ? group.memberCount : group.members?.length ?? 0;
  return base === 0 && group.organizerId ? 1 : base;
}

function to24h(t?: string | null) {
  if (!t) return undefined;
  const s = t.trim();
  const m24 = s.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (m24) return `${m24[1].padStart(2, '0')}:${m24[2]}`;
  const m12 = s.match(/^(\d{1,2}):([0-5]\d)\s*([ap]m)$/i);
  if (!m12) return undefined;
  let h = parseInt(m12[1], 10) % 12;
  if (m12[3].toLowerCase() === 'pm') h += 12;
  return `${String(h).padStart(2, '0')}:${m12[2]}`;
}

function to12h(hhmm?: string) {
  if (!hhmm) return undefined;
  const [hh, mm] = hhmm.split(':').map(Number);
  const period = hh >= 12 ? 'PM' : 'AM';
  const h12 = ((hh + 11) % 12) + 1;
  return `${h12}:${String(mm).padStart(2, '0')} ${period}`;
}

// “Wednesdays · 6:00 PM”, “Daily · 7:30 PM”, “Monthly · 6:00 PM”
function formatSquadSchedule(group: any): string {
  const freq: string | undefined = group.frequency;
  const day: string | undefined = group.dayOfWeek;
  const t24 = to24h(group.suggestedTime);
  const time = to12h(t24) ?? undefined;

  const dayName = day ? day.charAt(0).toUpperCase() + day.slice(1) : undefined;

  if (freq === 'daily') return time ? `Daily · ${time}` : 'Daily';
  if (freq === 'weekly') {
    if (dayName && time) return `${dayName}s · ${time}`;
    if (dayName) return `${dayName}s`;
    return time ? `Weekly · ${time}` : 'Weekly';
  }
  if (freq === 'monthly') return time ? `Monthly · ${time}` : 'Monthly';
  return time ?? 'Schedule TBA';
}

function isFsTimestamp(v: any): v is { seconds?: number; _seconds?: number } {
  return v && typeof v === 'object' && ('seconds' in v || '_seconds' in v);
}

/** Build a real Date for ventures; return null for squads or if missing */
function buildEventDateTime(group: any): Date | null {
  if (group.isRecurring) return null; // squads don't have a single event datetime

  // 0) If it's a number (epoch ms)
  if (typeof group.eventDate === 'number' && Number.isFinite(group.eventDate)) {
    const d = new Date(group.eventDate);
    const t = to24h(group.eventTime);
    if (t) {
      const [hh, mm] = t.split(':');
      d.setHours(Number(hh), Number(mm), 0, 0);
    }
    return isNaN(d.getTime()) ? null : d;
  }

  // 1) Firestore Timestamp-like
  if (isFsTimestamp(group.eventDate)) {
    const secs = (group.eventDate.seconds ?? group.eventDate._seconds) as number;
    const d = new Date(secs * 1000);
    const t = to24h(group.eventTime);
    if (t) {
      const [hh, mm] = t.split(':');
      d.setHours(Number(hh), Number(mm), 0, 0);
    }
    return d;
  }

  // 2) Real Date
  if (group.eventDate instanceof Date && !isNaN(group.eventDate.getTime())) {
    const d = new Date(group.eventDate);
    const t = to24h(group.eventTime);
    if (t) {
      const [hh, mm] = t.split(':');
      d.setHours(Number(hh), Number(mm), 0, 0);
    }
    return d;
  }

  // 3) String (YYYY-MM-DD or ISO)
  if (typeof group.eventDate === 'string') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(group.eventDate)) {
      const time = to24h(group.eventTime) ?? '00:00';
      return new Date(`${group.eventDate}T${time}:00`);
    }
    const d = new Date(group.eventDate);
    if (!isNaN(d.getTime())) return d;
  }

  return null;
}

function formatWhenLabel(group: any): string {
  const d = buildEventDateTime(group);
  if (!d) return 'Date TBA';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

type GroupListProps = {
  filterType: 'recurring' | 'one-time';
  cityFilter?: string;
  initialGroups: Group[];
  /** If true, do not re-fetch on the client (use server data as source of truth). */
  disableClientFetch?: boolean;
};

const fetcher = (url: string) =>
  fetch(url).then((r) => {
    if (!r.ok) throw new Error('Failed to fetch groups');
    return r.json();
  });

/* ---------------------------- component ---------------------------- */

export function GroupList({
  filterType,
  cityFilter,
  initialGroups,
  disableClientFetch = false,
}: GroupListProps) {
  const { toast } = useToast();
  const { currentUser } = useAuth();
  const sp = useSearchParams();
  const wall = sp.get('wall') || undefined;

  const userId = (currentUser as any)?.uid ?? (currentUser as any)?.id;

  const endpoint = filterType === 'recurring' ? '/api/squads' : '/api/ventures';
  const params = new URLSearchParams();
  if (cityFilter) params.set('city', cityFilter);
  if (wall) params.set('wall', wall);
  const key = `${endpoint}${params.toString() ? `?${params.toString()}` : ''}`;

  const swrKey = disableClientFetch ? null : key;

  const { data, isLoading } = useSWR<Group[]>(
    swrKey,
    fetcher,
    {
      fallbackData: initialGroups,
      revalidateOnMount: false,
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
      dedupingInterval: 10000,
      keepPreviousData: true,
      shouldRetryOnError: false,
    }
  );

  const groups = data ?? initialGroups;

  if ((!groups || groups.length === 0) && isLoading) {
    return (
      <div className="text-center">
        <Loader2 className="size-8 animate-spin" />
      </div>
    );
  }

  if (!groups?.length) {
    return (
      <p className="py-8 text-center text-muted-foreground">
        No {filterType === 'recurring' ? 'squads' : 'ventures'} found. Why not create one?
      </p>
    );
  }

  const handleRequestAction = async (group: Group) => {
    if (!userId) {
      toast({
        variant: 'destructive',
        title: 'Not signed in',
        description: 'Please log in to request to join.',
      });
      return;
    }
    const result = await requestToJoinSquadOrVenture(group.id, userId);
    toast({
      title: result.success ? 'Request Submitted' : 'Error',
      description: result.success
        ? `Your request to join "${group.name}" has been sent.`
        : result.message,
      variant: result.success ? 'default' : 'destructive',
    });
  };

  const handleImInterested = async (group: Group) => {
    if (!userId) {
      toast({
        variant: 'destructive',
        title: 'Not signed in',
        description: 'Please log in to express interest.',
      });
      return;
    }
    const result = await expressInterestInSquad(group.id, userId);
    toast({
      title: result.success ? 'Interest Noted!' : 'Error',
      description: result.success
        ? `Your interest in "${group.name}" has been recorded. The host will be notified.`
        : result.message,
      variant: result.success ? 'default' : 'destructive',
    });
  };

  return (
    <div className="grid auto-rows-max gap-6 grid-cols-1 md:auto-rows-fr md:grid-cols-2 lg:grid-cols-3">
      {groups.map((group) => {
        const isFull =
          typeof group.maxParticipants === 'number' &&
          group.memberCount >= group.maxParticipants;

        const hasExpressedInterest =
          !!userId && group.interestedUserIds?.includes(userId);

        const isHost = !!userId && userId === group.organizerId;

        const detailPath = group.isRecurring ? `/squads/${group.id}` : `/ventures/${group.id}`;

        return (
          <Card
            key={group.id}
            className="flex flex-col overflow-hidden rounded-2xl shadow-lg transition-shadow hover:shadow-xl md:h-full"
          >
            {/* Image banner with overlays */}
            <div className="relative aspect-[16/9] w-full">
              <Image
                src={
                  group.imageUrl ||
                  `https://placehold.co/960x540.png?text=${(group.name || 'Group').slice(0, 8)}`
                }
                alt={group.name}
                fill
                className="object-cover"
                sizes="(max-width:768px) 100vw, (max-width:1024px) 50vw, 33vw"
              />

              {group.isPrivate && (
                <Badge variant="secondary" className="absolute left-3 top-3 z-10">
                  <Lock className="mr-1 size-3" />
                  Private
                </Badge>
              )}

              <div className="absolute right-3 top-3 z-10 flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  className="size-8 rounded-[12px] focus-visible:ring-2 focus-visible:ring-blue-500"
                  aria-label="Save"
                >
                  <Bookmark className="size-4" />
                </Button>
              </div>

              <div className="absolute bottom-3 left-3 z-10">
                <Badge className="bg-background/80 text-foreground shadow-sm">
                  <Users className="mr-1 size-3" />
                  {countInterestedExcludingHost(group)} interested
                </Badge>
              </div>

              <div className="absolute bottom-3 right-3 z-10">
                <Badge className="bg-background/80 text-foreground shadow-sm">
                  <Users className="mr-1 size-3" />
                  {countGoingIncludingHost(group)} going
                </Badge>
              </div>

              <Link
                href={detailPath}
                className="absolute inset-0 z-0"
                aria-label={`Open ${group.name}`}
              />
            </div>

            <div className="flex flex-1 flex-col p-4">
              <CardTitle className="mb-1 line-clamp-2 font-headline text-base leading-snug md:text-[15px]">
                {group.name}
              </CardTitle>

              <div className="mb-2 flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <Calendar className="size-4" />
                  {group.isRecurring ? formatSquadSchedule(group) : formatWhenLabel(group)}
                </span>
                <span>•</span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="size-4" />
                  {(group as any).city || (group as any).organizerCity || 'Location TBA'}
                </span>
              </div>

              <ReadMore
                text={group.description}
                mode="link-only"
                clamp={2}
                title={group.name}
                hostName={(group as any).organizerName}
                hostId={group.organizerId}
              />

              {Array.isArray((group as any).tags) && (
                <div className="mt-auto flex flex-wrap gap-2">
                  {(group as any).tags.slice(0, 3).map((tag: string) => (
                    <Badge key={tag} variant="outline">
                      {tag}
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-auto border-t">
              <div className="grid items-center gap-3 p-4 grid-cols-[minmax(0,1fr)_auto]">
                <div>
                  {isHost ? (
                    <Button
                      asChild
                      className="h-10 min-w-32 w-full rounded-[12px] px-4 font-medium shadow-md sm:w-auto"
                    >
                      <Link href={`${detailPath}/edit`}>
                        <Edit className="mr-2 size-4" />
                        Manage
                      </Link>
                    </Button>
                  ) : isFull ? (
                    <Button
                      onClick={() => handleImInterested(group)}
                      disabled={hasExpressedInterest}
                      variant="secondary"
                      className="h-10 min-w-36 w-full rounded-[12px] px-4 font-medium shadow-md sm:w-auto"
                    >
                      <CircleStar className="mr-2 size-4" />
                      {hasExpressedInterest ? 'Interest Sent' : "I'm Interested"}
                    </Button>
                  ) : (
                    <Button
                      onClick={() => handleRequestAction(group)}
                      className="h-10 min-w-32 w-full rounded-[12px] px-4 font-medium shadow-md sm:w-auto"
                    >
                      <Plus className="mr-2 size-4" />
                      Ask to join
                    </Button>
                  )}
                </div>

                <div className="justify-self-end">
                  <Button
                    type="button"
                    variant="ghost"
                    className="size-9 rounded-[12px] focus-visible:ring-2 focus-visible:ring-blue-500"
                    onClick={() => {
                      const url = `${window.location.origin}${detailPath}`;
                      const title = group.name ?? 'Exire group';
                      const text = group.isRecurring
                        ? `Join this squad: ${title}`
                        : `Check out this venture: ${title}`;
                      if (navigator.share) {
                        navigator
                          .share({ title, text, url })
                          .catch(() => {});
                      } else {
                        navigator.clipboard?.writeText(url);
                        toast({
                          title: 'Link copied',
                          description: 'Share it anywhere.',
                        });
                      }
                    }}
                    aria-label="Share"
                  >
                    <Share2 className="size-4" />
                  </Button>
                </div>
              </div>
            </div>
          </Card>
        );
      })}
    </div>
  );
}
