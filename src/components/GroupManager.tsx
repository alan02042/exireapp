// src/components/GroupManager.tsx
'use client';

import { EmptyState } from '@/components/ui/EmptyState';
import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import type { Group } from '@/types/group';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Loader2, PlusCircle, Edit, ExternalLink, Mouse, Compass } from 'lucide-react';
import { useToast } from "@/hooks/use-toast";
import { parseISO } from 'date-fns';
import { useAuth } from '@/lib/auth';

type ExploreEvent = {
  id: string;
  title: string;
  city?: string;
  venueName?: string;
  startAtISO?: string;
  isFree?: boolean;
};

type GroupExtras = {
  organizerCity?: string;
  organizerName?: string;
};
type UGroup = Group & GroupExtras;

// Compact, divided list row used by hosted/joined groups
function CompactRow({
  group,
  variant, // 'hosted' (you manage) or 'joined'
}: {
  group: UGroup;
  variant: 'hosted' | 'joined';
}) {
  const isSquad = !!group.isRecurring;
  const members =
    typeof group.memberCount === 'number'
      ? group.memberCount
      : group.members?.length ?? 0;
  const city = (group as any).city || (group as any).organizerCity;

  const meta = [
    isSquad ? 'Squad' : 'Venture',
    `${members} ${members === 1 ? 'member' : 'members'}`,
    city && String(city),
  ].filter(Boolean).join(' • ');

  const href =
    variant === 'hosted'
      ? `/manage/${group.id}/edit`
      : isSquad
      ? `/squads/${group.id}`
      : `/ventures/${group.id}`;

  return (
    <li className="py-3">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-medium leading-5">
            {group.name}
          </div>
          <div className="mt-0.5 truncate text-xs text-muted-foreground">
            {meta}
          </div>
        </div>

        <Button
          asChild
          size="xs"
          variant={variant === 'hosted' ? 'outline' : 'ghost'}
          className="h-8 w-8 shrink-0 rounded-full"
          aria-label={variant === 'hosted' ? 'Manage group' : 'Open group'}
        >
          <Link href={href}>
            {variant === 'hosted' ? (
              <Edit className="h-4 w-4" />
            ) : (
              <ExternalLink className="h-4 w-4" />
            )}
          </Link>
        </Button>
      </div>
    </li>
  );
}

// Simple row for Explore events (attending)
function CompactEventRow({ ev }: { ev: {
  id: string; title: string; city?: string; venueName?: string; startAtISO?: string; isFree?: boolean;
}}) {
  const metaBits = [
    ev.startAtISO ? new Date(ev.startAtISO).toLocaleString() : null,
    ev.venueName || ev.city || null,
    typeof ev.isFree === 'boolean' ? (ev.isFree ? 'Free' : 'Paid') : null,
  ].filter(Boolean) as string[];

  return (
    <li className="py-3">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-medium leading-5">{ev.title}</div>
          <div className="mt-0.5 truncate text-xs text-muted-foreground">
            {metaBits.join(' • ')}
          </div>
        </div>

        <Button
          asChild
          size="xs"
          variant="ghost"
          className="h-8 w-8 shrink-0 rounded-full"
          aria-label="Open event"
        >
          {/* Adjust route if your event detail page differs */}
          <Link href={`/explore/e/${ev.id}`}>
            <ExternalLink className="h-4 w-4" />
          </Link>
        </Button>
      </div>
    </li>
  );
}

export function GroupManager() {
  const [myGroups, setMyGroups] = useState<UGroup[]>([]);
  const [joinedGroups, setJoinedGroups] = useState<UGroup[]>([]);
  const [savedEvents, setSavedEvents] = useState<UGroup[]>([]);
  const [myEvents, setMyEvents] = useState<ExploreEvent[]>([]);
  const [joinedGroupFilter, setJoinedGroupFilter] = useState<'all' | 'squad' | 'venture'>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingEvents, setIsLoadingEvents] = useState(true);
  const { currentUser } = useAuth();
  const { toast } = useToast();

  // Helper: fetch JSON safely
  async function getJson<T = any>(res: Response): Promise<T | null> {
    if (!res.ok) return null;
    try {
      return (await res.json()) as T;
    } catch {
      return null;
    }
  }

  // Helper: fetch a single group by id (try both squad/venture endpoints)
  async function fetchGroupById(id: string): Promise<UGroup | null> {
    // Prefer a single /api/groups/[id] if you add one later; for now try both.
    const endpoints = [`/api/squads/${id}`, `/api/ventures/${id}`];
    for (const url of endpoints) {
      try {
        const res = await fetch(url);
        const data = await getJson<UGroup>(res);
        if (data) return data;
      } catch {}
    }
    return null;
  }

  // Load squads/ventures (hosted/joined)
  useEffect(() => {
    async function loadData() {
      const id = currentUser?.uid; // ✅ ID-first (Auth UID == Firestore doc id)
      if (!id) {
        setIsLoading(false);
        return;
      }
      setIsLoading(true);

      let allGroups: UGroup[] = [];
      try {
        const [squadsRes, venturesRes] = await Promise.all([
          fetch(`/api/squads?organizerId=${id}`),
          fetch(`/api/ventures?organizerId=${id}`),
        ]);
        const [squads, ventures] = await Promise.all([
          getJson<UGroup[]>(squadsRes).then(v => v ?? []),
          getJson<UGroup[]>(venturesRes).then(v => v ?? []),
        ]);
        allGroups = [...squads, ...ventures];
      } catch (error) {
        console.error('Error fetching groups:', error);
        toast({ variant: "destructive", title: "Error", description: "Could not load groups due to a network error." });
      }

      // Hosted by me
      const mine = allGroups
        .filter(g => g.organizerId === id)
        .sort((a, b) => a.name.localeCompare(b.name));
      setMyGroups(mine);

      // Joined by me
      const joinedIds = Array.isArray((currentUser as any)?.joinedGroupIds)
        ? (currentUser as any).joinedGroupIds as string[]
        : [];
      const joined = allGroups
        .filter(g => joinedIds.includes(g.id) && g.organizerId !== id)
        .sort((a, b) => a.name.localeCompare(b.name));
      setJoinedGroups(joined);

      // Saved events (ensure they show even if I don't host/join them)
      try {
        const raw = localStorage.getItem('savedExploreEvents');
        if (raw) {
          const wantIds = new Set<string>(JSON.parse(raw));
          const inAll = allGroups.filter(g => wantIds.has(g.id) && !g.isRecurring);

          // Fetch any missing by id
          const missingIds = [...wantIds].filter(x => !inAll.find(g => g.id === x));
          const fetchedMissing = (await Promise.all(missingIds.map(fetchGroupById)))
            .filter(Boolean) as UGroup[];

          const combined = [...inAll, ...fetchedMissing].filter(g => !g.isRecurring);
          combined.sort((a, b) => {
            const aIso = typeof a.eventDate === 'string' ? a.eventDate : '1970-01-01';
            const bIso = typeof b.eventDate === 'string' ? b.eventDate : '1970-01-01';
            return parseISO(aIso).getTime() - parseISO(bIso).getTime();
          });
          setSavedEvents(combined);
        } else {
          setSavedEvents([]);
        }
      } catch (error) {
        console.error("Error loading saved events from localStorage", error);
        toast({ variant: "destructive", title: "Error", description: "Could not load saved events." });
      }

      setIsLoading(false);
    }
    loadData();
  }, [toast, currentUser]);

  // Load Explore "attending" events
  useEffect(() => {
    let cancelled = false;
    async function loadAttending() {
      const id = currentUser?.uid;
      if (!id) {
        setMyEvents([]);
        setIsLoadingEvents(false);
        return;
      }
      setIsLoadingEvents(true);
      try {
        const res = await fetch(`/api/explore/attending?userId=${id}`, { cache: 'no-store' });
        const data = (await res.json()) as ExploreEvent[]; // expecting this shape
        if (!cancelled) setMyEvents(Array.isArray(data) ? data : []);
      } catch (e) {
        if (!cancelled) {
          setMyEvents([]);
          toast({ variant: "destructive", title: "Error", description: "Could not load your attending events." });
        }
      } finally {
        if (!cancelled) setIsLoadingEvents(false);
      }
    }
    loadAttending();
    return () => { cancelled = true; };
  }, [currentUser, toast]);

  const filteredJoinedGroups = useMemo(() => {
    if (joinedGroupFilter === 'squad') return joinedGroups.filter(g => g.isRecurring);
    if (joinedGroupFilter === 'venture') return joinedGroups.filter(g => !g.isRecurring);
    return joinedGroups;
  }, [joinedGroups, joinedGroupFilter]);

  return (
    <div className="space-y-8">
      {/* Hosted */}
      <Card className="relative rounded-xl shadow-lg">
        <CardHeader className="py-3">
          <CardTitle className="font-headline text-base">Squads and ventures you are hosting</CardTitle>
        </CardHeader>
        <CardContent className="pt-0 pb-16">
          {isLoading ? (
            <div className="flex items-center justify-center p-4">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
              <span className="ml-2">Loading your groups...</span>
            </div>
          ) : myGroups.length === 0 ? (
            <div className="text-xs [&_h2]:text-base [&_p]:text-xs [&_img]:h-20 [&_img]:w-20">
              <EmptyState
                title="You have not created any squad or venture yet"
                illustration="/empty-groups.webp"
              />
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {myGroups.map((group) => (
                <CompactRow key={group.id} group={group} variant="hosted" />
              ))}
            </ul>
          )}
        </CardContent>

        <div className="absolute bottom-4 right-4">
          <Button
            asChild
            size="sm"
            className="rounded-full shadow-md"
            aria-label="Create a squad or venture"
          >
            <Link href="/create">
              <PlusCircle className="mr-1 h-4 w-4" />
              Create
            </Link>
          </Button>
        </div>
      </Card>

      {/* Joined */}
      <Card className="relative rounded-xl shadow-lg">
        <CardHeader className="py-3">
          <CardTitle className="font-headline text-base">Squads and ventures you've joined</CardTitle>
        </CardHeader>
        <CardContent className="pt-0 pb-16">
          {isLoading ? (
            <div className="flex items-center justify-center p-4">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
              <span className="ml-2">Loading joined groups...</span>
            </div>
          ) : joinedGroups.length === 0 ? (
            <div className="text-xs [&_h2]:text-base [&_p]:text-xs [&_img]:h-20 [&_img]:w-20">
              <EmptyState
                title="You haven't joined any squads or ventures yet"
                illustration="/empty-groups.webp"
              />
            </div>
          ) : (
            <>
              <div className="mb-4 flex justify-center gap-2">
                <Button variant={joinedGroupFilter === 'all' ? 'default' : 'outline'} size="sm" onClick={() => setJoinedGroupFilter('all')}>All</Button>
                <Button variant={joinedGroupFilter === 'squad' ? 'default' : 'outline'} size="sm" onClick={() => setJoinedGroupFilter('squad')}>Squads</Button>
                <Button variant={joinedGroupFilter === 'venture' ? 'default' : 'outline'} size="sm" onClick={() => setJoinedGroupFilter('venture')}>Ventures</Button>
              </div>
              {filteredJoinedGroups.length === 0 ? (
                <EmptyState title="No groups match this filter" />
              ) : (
                <ul className="divide-y divide-border">
                  {filteredJoinedGroups.map((group) => (
                    <CompactRow key={group.id} group={group} variant="joined" />
                  ))}
                </ul>
              )}
            </>
          )}
        </CardContent>
        <div className="absolute bottom-4 right-4 flex gap-2">
          {/* Desktop */}
          <Button asChild size="sm" className="hidden md:inline-flex rounded-full shadow-md">
            <Link href="/ventures">
              <Mouse className="h-4 w-4 mr-1" /> Browse
            </Link>
          </Button>
          {/* Mobile */}
          <Button asChild size="sm" className="md:hidden rounded-full shadow-md">
            <Link href="/squads">
              <Mouse className="h-4 w-4 mr-1" /> Browse
            </Link>
          </Button>
        </div>
      </Card>

      {/* Attending */}
      <Card className="relative rounded-xl shadow-lg">
        <CardHeader className="py-3">
          <CardTitle className="font-headline text-base">Events you're attending</CardTitle>
        </CardHeader>
        <CardContent className="pt-0 pb-16">
          {isLoadingEvents ? (
            <div className="flex items-center justify-center p-4">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
              <span className="ml-2">Loading your events...</span>
            </div>
          ) : myEvents.length === 0 ? (
            <div className="text-xs [&_h2]:text-base [&_p]:text-xs [&_img]:h-20 [&_img]:w-20">
              <EmptyState
                title="You're not attending any event yet"
                illustration="/empty-groups.webp"
              />
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {myEvents.map((ev) => (
                <CompactEventRow key={ev.id} ev={ev} />
              ))}
            </ul>
          )}
        </CardContent>

        <div className="absolute bottom-4 right-4">
          <Button
            asChild
            size="sm"
            className="rounded-full shadow-md"
            aria-label="Create a squad or venture"
          >
            <Link href="/explore">
              <Compass className="mr-1 h-4 w-4" />
              Explore
            </Link>
          </Button>
        </div>
      </Card>
    </div>
  );
}
