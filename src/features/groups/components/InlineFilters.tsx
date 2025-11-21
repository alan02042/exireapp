// src/features/groups/components/InlineFilters.tsx
'use client';

import { useSearchParams, useRouter } from 'next/navigation';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import {
  Command,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
} from '@/components/ui/command';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { MapPin, Filter as FilterIcon } from 'lucide-react';
import { useDebouncedCallback } from 'use-debounce';
import CityPicker from '@/features/groups/components/CityPicker';
import { cn } from '@/lib/utils';

type Props = {
  mode: 'squads' | 'ventures';
  wallCategories: { slug: string; name: string; icon?: string }[];
  suggestedCities?: string[];
  defaultCity?: string;
  country?: string;
  className?: string;
};

export default function InlineFilters({
  mode: _mode,                          // currently unused; keep for future and silence lint
  wallCategories,
  suggestedCities: _suggestedCities = [], // currently unused; same pattern
  defaultCity,
  country,
  className,
}: Props) {
  const sp = useSearchParams();
  const router = useRouter();

  const wall = sp.get('wall') ?? '';
  const city = sp.get('city') ?? defaultCity ?? '';

  const setParams = useDebouncedCallback(
    (next: Partial<Record<string, string | undefined>>) => {
      const q = new URLSearchParams(sp.toString());
      Object.entries(next).forEach(([k, v]) => {
        if (!v) q.delete(k);
        else q.set(k, v);
      });
      router.replace(`?${q.toString()}`, { scroll: false });
    },
    150
  );

  return (
    <div
      className={cn(
        'flex items-center justify-center gap-3 mt-2 mb-3',
        className
      )}
    >
      {/* Wall category pill */}
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="link" className="h-auto px-0 text-primary font-medium">
            <Badge
              variant="secondary"
              className="px-3 py-1 bg-primary/10 text-primary hover:bg-primary/15"
            >
              <FilterIcon className="mr-1 size-4" />
              {wall
                ? wallCategories.find((w) => w.slug === wall)?.name ?? 'All Categories'
                : 'All Categories'}
            </Badge>
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-72 p-0">
          <Command>
            <CommandInput placeholder="Search categories…" />
            <CommandList>
              <CommandEmpty>No category found.</CommandEmpty>
              <CommandGroup heading="Categories">
                <CommandItem value="all" onSelect={() => setParams({ wall: undefined })}>
                  All Categories
                </CommandItem>
                {wallCategories.map((c) => (
                  <CommandItem
                    key={c.slug}
                    value={c.name}
                    onSelect={() => setParams({ wall: c.slug })}
                  >
                    {c.name}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      {/* City pill (now powered by Google Places) */}
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="link" className="h-auto px-0 text-primary font-medium">
            <Badge
              variant="secondary"
              className="px-3 py-1 bg-primary/10 text-primary hover:bg-primary/15"
            >
              <MapPin className="mr-1 size-4" />
              {city || 'All Cities'}
            </Badge>
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-80 p-0">
          <CityPicker country={country} />
        </PopoverContent>
      </Popover>
    </div>
  );
}
