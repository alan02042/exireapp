// src/components/explore/ExploreEventCard.tsx
'use client';

import React, { useMemo, useState, useCallback } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Card, CardContent, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  MapPin,
  Calendar as CalendarIcon,
  Users,
  Heart,
  MessageCircle,
  Share2,
  BadgeDollarSign,
  Sparkles,
  Bookmark,
} from 'lucide-react';
import type { Event } from '@/types/event';
import { cn } from '@/lib/utils';
import { toggleSavedExplore } from '@/services/saved-service';
import { toggleLike } from '@/services/event-engagement';
import { EventCommentsSheet } from '@/components/explore/EventCommentsSheet';
import { ActionIcon } from '@/components/ui/ActionIcon';
import { FollowBusinessButton } from '@/components/business/FollowBusinessButton';
import { useAuth } from '@/lib/auth';

/** Loose helpers so the card is resilient to partial data */
function firstNonEmpty(...vals: (string | undefined | null)[]) {
  return vals.find((v) => typeof v === 'string' && v.trim().length > 0) || '';
}
function fmtDate(d?: string) {
  if (!d) return '';
  const t = Date.parse(d);
  if (Number.isNaN(t)) return d;
  return new Date(t).toLocaleDateString();
}
function priceLabel(e: any): string | null {
  if (e?.isFree === true) return 'FREE EVENT';
  const min = typeof e?.priceMin === 'number' ? e.priceMin : undefined;
  if (min === 0) return 'FREE EVENT';
  if (typeof min === 'number') return `From $${Math.round(min)}`;
  return null;
}
function mapsHref(e: any) {
  const parts = [e?.venue, e?.location, e?.city, e?.state, e?.country].filter(Boolean);
  const q = encodeURIComponent(parts.join(', ').trim());
  return `https://maps.google.com/?q=${q}`;
}

interface ExploreEventCardProps {
  event: Event & {
    eventDate?: string;
    eventTime?: string;
    startAtISO?: string;
    city?: string;
    state?: string;
    country?: string;
    venue?: string;
    sponsored?: boolean;
    isFree?: boolean;
    priceMin?: number;
    ticketUrl?: string;
    organizerHandle?: string;
    organizerAvatarUrl?: string;
    organizerUid?: string; // (often present)
    organizerId?: string; // (sometimes present)
    organizerRole?: string;
    organizerBusinessVerified?: boolean;
    likesCount?: number;
    commentsCount?: number;
    /** Optional: pre-known saved state if you fetch it elsewhere */
    isSaved?: boolean;
    /** Optional: if you preload viewer like state */
    viewerHasLiked?: boolean;
  };
  className?: string;
  /** Optional: let parent know when saved state changes */
  onSavedChange?: (saved: boolean) => void;
}

export function ExploreEventCard({ event, className, onSavedChange }: ExploreEventCardProps) {
  const { currentUser } = useAuth();
  const viewerId = (currentUser as any)?.uid ?? (currentUser as any)?.id ?? null;

  const title = firstNonEmpty(event.name);
  const desc = firstNonEmpty(event.description);
  const dateStr = fmtDate(event.eventDate || (event as any).date);
  const timeStr = firstNonEmpty(event.eventTime);
  const where = firstNonEmpty(event.venue, event.location, event.city);
  const price = priceLabel(event);
  const organizerHandle = firstNonEmpty(event.organizerHandle);
  const organizerAvatar = firstNonEmpty(event.organizerAvatarUrl);

  const mapUrl = useMemo(() => mapsHref(event), [event]);

  // Organizer business detection + uid resolution
  const businessUid =
    (event as any).organizerUid ??
    (event as any).organizerId ??
    (event as any).businessUid ??
    null;

  const isBusinessAuthor =
    ['business', 'business-admin'].includes((event as any)?.organizerRole) ||
    !!(event as any)?.organizerBusinessVerified ||
    (event as any)?.isBusinessEvent === true;

  const showFollow =
    !!businessUid && isBusinessAuthor && !!viewerId && String(viewerId) !== String(businessUid);

  // ----- Saved state (Firestore-backed helper) -----
  const [saved, setSaved] = useState<boolean>(!!event.isSaved);
  const [saving, setSaving] = useState(false);

  const onSaveClick = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (saving) return;
    setSaving(true);
    // optimistic toggle
    setSaved((prev) => !prev);
    try {
      const res = await toggleSavedExplore(event);
      if (typeof res.saved === 'boolean') {
        setSaved(res.saved);
        onSavedChange?.(res.saved);
      }
    } catch {
      // revert on failure
      setSaved((prev) => !prev);
    } finally {
      setSaving(false);
    }
  };

  // ----- Likes (toggle via /api/events/:id/like) -----
  const [likeCount, setLikeCount] = useState<number>(Math.max(0, Number(event.likesCount || 0)));
  const [viewerLiked, setViewerLiked] = useState<boolean>(!!event.viewerHasLiked);
  const [liking, setLiking] = useState(false);

  const onLike = useCallback(async () => {
    if (liking) return;
    setLiking(true);

    // Optimistic toggle using functional updaters (no stale closure issues)
    setViewerLiked((prev) => {
      setLikeCount((c) => (prev ? Math.max(0, c - 1) : c + 1));
      return !prev;
    });

    try {
      const res = await toggleLike(event.id);

      if (res.success) {
        const { viewerHasLiked, likesCount } = res.data; // server response shape
        setViewerLiked(!!viewerHasLiked);
        setLikeCount(Math.max(0, Number(likesCount || 0)));
      } else {
        // revert optimistic on server-declared failure
        setViewerLiked((prev) => {
          setLikeCount((c) => (prev ? c + 1 : Math.max(0, c - 1)));
          return !prev;
        });
      }
    } catch {
      // revert optimistic on network error
      setViewerLiked((prev) => {
        setLikeCount((c) => (prev ? c + 1 : Math.max(0, c - 1)));
        return !prev;
      });
    } finally {
      setLiking(false);
    }
  }, [event.id, liking]);

  // ----- Comments (open sheet) -----
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentCount] = useState<number>(Math.max(0, Number(event.commentsCount || 0)));

  // ----- Share handler -----
  const onShare = useCallback(async () => {
    const url =
      typeof window !== 'undefined'
        ? `${window.location.origin}/events/${encodeURIComponent(event.id)}`
        : `/events/${encodeURIComponent(event.id)}`;

    if ((navigator as any).share) {
      try {
        await (navigator as any).share({
          title: title || 'Event',
          text: desc || undefined,
          url,
        });
        return;
      } catch {
        // fall through to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      // eslint-disable-next-line no-alert
      alert('Link copied!');
    } catch {
      // eslint-disable-next-line no-alert
      alert(url);
    }
  }, [event.id, title, desc]);

  return (
    <>
      <Card
        className={cn(
          'overflow-hidden shadow-md transition-shadow duration-300 hover:shadow-lg',
          className
        )}
      >
        {/* Top bar: organizer + sponsored + follow */}
        <div className="flex items-center justify-between px-4 pt-3">
          <div className="flex min-w-0 items-center gap-2">
            <div className="relative shrink-0 size-7 overflow-hidden rounded-[15px] bg-muted">
              {organizerAvatar ? (
                <Image
                  src={organizerAvatar}
                  alt={organizerHandle || 'Organizer'}
                  fill
                  style={{ objectFit: 'cover' }}
                />
              ) : (
                <div className="grid size-full place-content-center text-xs text-muted-foreground">
                  🏷️
                </div>
              )}
            </div>
            <div className="truncate text-sm">
              {organizerHandle ? (
                <span className="font-medium">@{organizerHandle}</span>
              ) : (
                <span className="text-muted-foreground">Organizer</span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {showFollow && <FollowBusinessButton businessUid={String(businessUid)} />}

            {event.sponsored && (
              <span className="inline-flex items-center gap-1 rounded-full border bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ml-2">
                <Sparkles className="size-3" /> Sponsored
              </span>
            )}
          </div>
        </div>

        {/* Image with overlays */}
        <div className="relative mt-2 h-48 w-full">
          <Image
            src={
              event.imageUrl ||
              `https://placehold.co/800x600?text=${encodeURIComponent(title || 'Event')}`
            }
            alt={title || 'Event image'}
            fill
            sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
            style={{ objectFit: 'cover' }}
          />

          {/* Price/Free pill (bottom-left) */}
          {price && (
            <div className="absolute bottom-3 left-3 rounded-full bg-background/90 px-2.5 py-1 text-[12px] font-semibold shadow backdrop-blur">
              {price}
            </div>
          )}

          {/* Top-right overlay actions: Save + Create Venture */}
          <div className="absolute right-3 top-3 flex items-center gap-2">
            <Button
              variant="secondary"
              size="xs"
              className={cn(
                'size-8 rounded-full bg-black/55 text-white hover:bg-primary/90',
                saved && 'bg-primary text-primary-foreground'
              )}
              aria-label={saved ? 'Unsave event' : 'Save event'}
              title={saved ? 'Unsave' : 'Save'}
              onClick={onSaveClick}
              disabled={saving}
            >
              <Bookmark className={cn('size-4', saved && 'fill-current')} />
            </Button>

            <Link
              href="/ventures/create"
              className="rounded-full bg-primary px-3 py-1 text-[12px] font-semibold text-primary-foreground shadow hover:opacity-90"
            >
              Create a Venture
            </Link>
          </div>
        </div>

        {/* Details */}
        <CardContent className="p-4">
          <h3 className="font-headline text-base font-bold md:text-lg line-clamp-2">{title}</h3>
          {desc && (
            <p className="mt-1 text-sm text-muted-foreground line-clamp-2">
              {desc}
            </p>
          )}

          <div className="mt-3 space-y-1.5 text-sm text-muted-foreground">
            {(dateStr || timeStr) && (
              <div className="flex items-center">
                <CalendarIcon className="mr-2 size-4" />
                <span>
                  {dateStr}
                  {timeStr ? ` • ${timeStr}` : ''}
                </span>
              </div>
            )}
            {where && (
              <Link
                href={mapUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center hover:underline"
              >
                <MapPin className="mr-2 size-4" />
                <span className="truncate">{where}</span>
              </Link>
            )}
          </div>

          {/* Tickets button (if available) */}
          {event.ticketUrl && (
            <div className="mt-3">
              <Button asChild className="w-full">
                <Link href={event.ticketUrl} target="_blank" rel="noopener noreferrer">
                  <BadgeDollarSign className="mr-2 size-4" />
                  Get Tickets
                </Link>
              </Button>
            </div>
          )}
        </CardContent>

        {/* Social / Actions row */}
        <CardFooter className="flex items-center justify-between px-4 pt-0 pb-4">
          <div className="flex items-center text-sm text-muted-foreground">
            <Users className="mr-1.5 size-4 text-primary" />
            <span className="font-medium">
              {Array.isArray((event as any).attendees)
                ? (event as any).attendees.length
                : 0}{' '}
              going
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <ActionIcon
              aria-label="Like"
              active={viewerLiked}
              onClick={onLike}
              disabled={liking}
              className="select-none"
            >
              <Heart className="size-4" />
              <span className="text-xs">{likeCount || ''}</span>
            </ActionIcon>

            <ActionIcon
              aria-label="Comment"
              onClick={() => setCommentsOpen(true)}
              className="select-none"
            >
              <MessageCircle className="size-4" />
              <span className="text-xs">{commentCount || ''}</span>
            </ActionIcon>

            <ActionIcon
              aria-label="Share"
              onClick={onShare}
              className="select-none"
            >
              <Share2 className="size-4" />
              <span className="text-xs">Share</span>
            </ActionIcon>
          </div>
        </CardFooter>
      </Card>

      {/* Comments Drawer */}
      <EventCommentsSheet
        eventId={event.id}
        open={commentsOpen}
        onOpenChange={setCommentsOpen}
        title={title}
      />
    </>
  );
}
