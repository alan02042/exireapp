// src/components/explore/ExploreFilters.tsx
'use client';

import { useEffect, useMemo } from 'react';
import { useSearchParams, useRouter, usePathname } from 'next/navigation';
import { useDebouncedCallback } from 'use-debounce';

import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Calendar } from '@/components/ui/calendar';
import { Label } from '@/components/ui/label';
import { LocationAutocomplete } from '@/components/ui/LocationAutocomplete';

import { cn } from '@/lib/utils';
import { format } from 'date-fns';
import {
  MapPin,
  Calendar as CalendarLucideIcon,
  DollarSign,
  XCircle,
} from 'lucide-react';

import { useAuth } from '@/lib/auth';

export function ExploreFilters() {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const { currentUser } = useAuth();

  // URL-derived state (read directly so pills always reflect current params)
  const price = (sp.get('freePaid') as 'all' | 'free' | 'paid') ?? 'all';
  const state = sp.get('state') ?? '';
  const dateStr = sp.get('date') ?? '';
  const selectedDate = useMemo(() => (dateStr ? new Date(dateStr) : undefined), [dateStr]);

  const currentUserState = currentUser?.state ?? '';

  // Debounced URL update
  const setParams = useDebouncedCallback((next: Partial<Record<string, string | undefined>>) => {
    const q = new URLSearchParams(sp.toString());
    Object.entries(next).forEach(([k, v]) => {
      if (!v) q.delete(k);
      else q.set(k, v);
    });
    const qs = q.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, 150);

  // Prefer user’s state when not set
  useEffect(() => {
    if (!state && currentUserState) {
      setParams({ state: currentUserState });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUserState]);

  const priceLabel = price === 'all' ? 'All Prices' : price === 'free' ? 'Free' : 'Paid';

  return (
    <div className="space-y-3 md:space-y-4">
      {/* Pills row */}
      <div className={cn('flex flex-wrap items-center gap-3 justify-center md:justify-start')}>
        {/* Price pill */}
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="link" className="px-0 h-auto text-primary font-medium">
              <Badge className="px-3 py-1 text-primary bg-primary/10 hover:bg-primary/15">
                <DollarSign className="h-4 w-4 mr-1" />
                {priceLabel}
              </Badge>
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-56">
            <div className="flex flex-col gap-2">
              <Label className="text-xs text-muted-foreground px-1">Price</Label>
              <div className="grid grid-cols-1 gap-2">
                <Button
                  variant={price === 'all' ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setParams({ freePaid: undefined })}
                >
                  All
                </Button>
                <Button
                  variant={price === 'free' ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setParams({ freePaid: 'free' })}
                >
                  Free
                </Button>
                <Button
                  variant={price === 'paid' ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setParams({ freePaid: 'paid' })}
                >
                  Paid
                </Button>
              </div>
            </div>
          </PopoverContent>
        </Popover>

        {/* State/Province pill */}
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="link" className="px-0 h-auto text-primary font-medium">
              <Badge className="px-3 py-1 text-primary bg-primary/10 hover:bg-primary/15">
                <MapPin className="h-4 w-4 mr-1" />
                {state || 'All States/Provinces'}
              </Badge>
            </Button>
          </PopoverTrigger>
          <PopoverContent className="p-3 w-80">
            <Label className="text-xs font-medium mb-1 block">State/Province</Label>
            <LocationAutocomplete
              value={state}
              onChange={(value) => setParams({ state: value || undefined })}
              placeholder="E.g., Alberta"
              className="h-9 text-sm"
            />
          </PopoverContent>
        </Popover>

        {/* Date pill */}
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="link" className="px-0 h-auto text-primary font-medium">
              <Badge className="px-3 py-1 text-primary bg-primary/10 hover:bg-primary/15">
                <CalendarLucideIcon className="h-4 w-4 mr-1" />
                {selectedDate ? format(selectedDate, 'MMM d, yyyy') : 'Any Date'}
              </Badge>
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-3">
            <div className="flex items-center gap-2">
              <Calendar
                mode="single"
                selected={selectedDate}
                onSelect={(d) => setParams({ date: d ? d.toISOString() : undefined })}
                initialFocus
              />
              {selectedDate && (
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => setParams({ date: undefined })}
                  aria-label="Clear date filter"
                  className="self-start mt-2"
                >
                  <XCircle className="h-4 w-4" />
                </Button>
              )}
            </div>
          </PopoverContent>
        </Popover>
      </div>
    </div>
  );
}
