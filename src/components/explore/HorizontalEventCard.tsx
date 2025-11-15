// src/components/explore/HorizontalEventCard.tsx
'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import type { Group } from '@/types/group';
import { Badge } from '@/components/ui/badge';
import { PlusCircle, Bookmark, Sparkles } from 'lucide-react';
import { format } from 'date-fns';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { toDate } from '@/lib/dates';
import { useState } from 'react';
import { toggleSavedExplore } from '@/services/saved-service';
import { useToast } from '@/hooks/use-toast';
import { FollowBusinessButton } from '@/components/business/FollowBusinessButton';

interface HorizontalEventCardProps {
  event: Group & {
    // optional fields often present in Explore data
    activityType?: string;
    eventDate?: string | null;
    eventTime?: string | null;
    city?: string | null;
    isFree?: boolean;
    priceMin?: number | null;
    soldPercentage?: number;
    sponsored?: boolean;
    isSaved?: boolean; // optional initial state
    location?: string | null;

    // organizer/business identity used for Follow button (any one may exist)
    businessUid?: string | null;
    organizerUid?: string | null;
    organizerId?: string | null;
  };
  /** Optional: legacy prop; if provided, we’ll call it after toggling */
  onToggleSave?: (eventId: string, nextSaved?: boolean) => void;
}

export function HorizontalEventCard({ event, onToggleSave }: HorizontalEventCardProps) {
  const router = useRouter();
  const { toast } = useToast();

  const title = event.name || 'Untitled';
  const d = toDate(event.eventDate);
  const formattedDate = d ? format(d, 'MMM d, yyyy') : 'Date TBD';
  const city =
    event.city ||
    (typeof event.location === 'string'
      ? event.location.split(',')[0]?.trim() || 'Location TBD'
      : 'Location TBD');

  // Use any available organizer/business id for Follow button
  const businessUid =
    (event as any).businessUid ??
    (event as any).organizerUid ??
    (event as any).organizerId ??
    null;

  // Price/Free display
  let priceDisplay: React.ReactNode = null;
  if (event.isFree === true || event.priceMin === 0) {
    priceDisplay = (
      <Badge variant="secondary" className="text-xs bg-green-100 text-green-700">
        Free
      </Badge>
    );
  } else if (typeof event.priceMin === 'number') {
    priceDisplay = (
      <Badge variant="secondary" className="text-xs bg-blue-100 text-blue-700">
        From ${Math.round(event.priceMin)}
      </Badge>
    );
  } else if (event.isFree === false) {
    priceDisplay = (
      <Badge variant="secondary" className="text-xs bg-blue-100 text-blue-700">
        Paid
      </Badge>
    );
  }

  // Saved state (optimistic)
  const [saved, setSaved] = useState<boolean>(!!event.isSaved);
  const [saving, setSaving] = useState(false);

  const handleCreateVentureClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const queryParams = new URLSearchParams();
    if (event.name) queryParams.append('name', event.name);
    if (event.activityType) queryParams.append('activityType', event.activityType);
    if (event.location) queryParams.append('location', event.location);
    if (event.eventDate ?? '') queryParams.append('eventDate', String(event.eventDate));
    if (event.eventTime ?? '') queryParams.append('eventTime', String(event.eventTime));
    if (event.imageUrl ?? '') queryParams.append('imageUrl', String(event.imageUrl));
    router.push(`/ventures/create?${queryParams.toString()}`);
  };

  const handleSaveClick = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (saving) return;

    setSaving(true);
    const prev = saved;
    setSaved(!prev); // optimistic

    try {
      const res = await toggleSavedExplore({
        id: event.id,
        snapshot: {
          name: event.name ?? null,
          description: event.description ?? null,
          imageUrl: event.imageUrl ?? null,
          eventDate: (event.eventDate ?? null) as string | null,
          eventTime: event.eventTime ?? null,
          city:
            event.city ??
            (typeof event.location === 'string'
              ? event.location.split(',')[0]?.trim() ?? null
              : null),
          state: (event as any).state ?? null,
          isFree: typeof event.isFree === 'boolean' ? event.isFree : null,
          priceMin: typeof event.priceMin === 'number' ? event.priceMin : null,
          sponsored: !!event.sponsored,
          ticketUrl: (event as any).ticketUrl ?? null,
          organizerHandle: (event as any).organizerHandle ?? null,
          organizerAvatarUrl: (event as any).organizerAvatarUrl ?? null,
        } satisfies import('@/services/saved-service').ToggleSavedSnapshot,
      });

      if (typeof res.saved === 'boolean') {
        setSaved(res.saved);
        onToggleSave?.(event.id, res.saved);
        toast({
          title: res.saved ? 'Saved' : 'Removed from saved',
          description: res.saved
            ? 'This event was added to your Saved list.'
            : 'This event was removed from your Saved list.',
        });
      } else {
        // if API returned weird shape, revert
        setSaved(prev);
      }
    } catch (err: any) {
      setSaved(prev); // revert optimistic state
      toast({
        title: 'Could not save event',
        description: err?.message ?? 'Please try again in a moment.',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Link href={`/events/${event.id}`} className="block group">
      <div className="w-60 sm:w-64 md:w-72 flex-shrink-0 space-y-2 bg-card p-2 rounded-lg shadow-sm hover:shadow-md transition-shadow">
        <div className="relative aspect-[16/10] rounded-md overflow-hidden bg-muted">
          <Image
            src={
              event.imageUrl ||
              `https://placehold.co/320x200.png?text=${encodeURIComponent(title.slice(0, 3))}`
            }
            alt={title}
            fill
            style={{ objectFit: 'cover' }}
            sizes="(max-width: 640px) 60vw, (max-width: 768px) 64vw, (max-width: 1024px) 72vw, 288px"
            className="group-hover:scale-105 transition-transform duration-300"
          />

          {/* Top-left tags */}
          <div className="absolute left-2 top-2 flex items-center gap-1.5">
            {event.sponsored && (
              <Badge className="bg-amber-50 text-amber-700 border-amber-200 text-[11px] px-2 py-0.5 inline-flex items-center gap-1">
                <Sparkles className="h-3 w-3" /> Sponsored
              </Badge>
            )}
            {event.activityType && (
              <Badge
                variant="secondary"
                className="text-xs bg-black/60 text-white backdrop-blur-sm"
                title={event.activityType}
              >
                {event.activityType}
              </Badge>
            )}
          </div>

          {/* Top-right actions */}
          <div className="absolute top-2 right-2 flex space-x-1.5">
            <Button
              variant="ghost"
              size="xs"
              className={cn(
                'p-1.5 rounded-full h-7 w-7 text-white bg-black/40 hover:bg-primary/80 focus:outline-none focus:ring-2 focus:ring-primary',
                saved && 'bg-primary'
              )}
              onClick={handleSaveClick}
              aria-label={saved ? `Unsave ${title}` : `Save ${title} for later`}
              title={saved ? 'Unsave' : 'Save'}
              disabled={saving}
            >
              <Bookmark className={cn('w-4 h-4', saved && 'fill-current')} />
            </Button>
            <Button
              variant="ghost"
              size="xs"
              className="p-1.5 bg-black/40 text-white rounded-full hover:bg-primary/80 focus:outline-none focus:ring-2 focus:ring-primary h-7 w-7"
              onClick={handleCreateVentureClick}
              aria-label={`Create a Venture for ${title}`}
              title="Create a Venture"
            >
              <PlusCircle className="w-4 h-4" />
            </Button>
          </div>
        </div>

        <div>
          <p className="text-xs text-primary font-semibold uppercase tracking-wide">
            {formattedDate} {event.eventTime && `• ${event.eventTime}`}
          </p>
          <h3
            className="text-base font-semibold mt-0.5 truncate group-hover:text-primary transition-colors"
            title={title}
          >
            {title}
          </h3>
          <p className="text-xs text-muted-foreground truncate" title={event.location || city}>
            {city}
          </p>

          {/* Follow business (when we can infer an organizer/business id) */}
          {businessUid && (
            <div className="mt-2">
              <FollowBusinessButton businessUid={businessUid} />
            </div>
          )}

          <div className="flex items-center justify-between mt-1.5 text-xs">
            {priceDisplay}
            {typeof event.soldPercentage === 'number' && event.soldPercentage > 70 && (
              <Badge variant="destructive" className="text-xs">
                Over {Math.round(event.soldPercentage)}% Sold
              </Badge>
            )}
          </div>
        </div>
      </div>
    </Link>
  );
}
