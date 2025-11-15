// src/features/groups/components/InlineFilters.tsx
'use client';

import { useSearchParams, useRouter } from 'next/navigation';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { Command, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem } from '@/components/ui/command';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { MapPin, Filter as FilterIcon } from 'lucide-react';
import type { WallCategory } from '@/types/wall';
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

export default function InlineFilters({ mode, wallCategories, suggestedCities = [], defaultCity, country, className }: Props) {
  const sp = useSearchParams();
  const router = useRouter();

  const wall = sp.get('wall') ?? '';
  const city = sp.get('city') ?? defaultCity ?? '';

  const setParams = useDebouncedCallback((next: Partial<Record<string,string|undefined>>) => {
    const q = new URLSearchParams(sp.toString());
    Object.entries(next).forEach(([k,v]) => {
      if (!v) q.delete(k); else q.set(k, v);
    });
    router.replace(`?${q.toString()}`, { scroll: false });
  }, 150);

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
          <Button variant="link" className="px-0 h-auto text-primary font-medium">
            <Badge variant="secondary" className="px-3 py-1 text-primary bg-primary/10 hover:bg-primary/15">
              <FilterIcon className="h-4 w-4 mr-1" />
              {wall ? wallCategories.find(w=>w.slug===wall)?.name ?? 'All Categories' : 'All Categories'}
            </Badge>
          </Button>
        </PopoverTrigger>
        <PopoverContent className="p-0 w-72">
          <Command>
            <CommandInput placeholder="Search categories…" />
            <CommandList>
              <CommandEmpty>No category found.</CommandEmpty>
              <CommandGroup heading="Categories">
                <CommandItem value="all" onSelect={() => setParams({ wall: undefined })}>
                  All Categories
                </CommandItem>
                {wallCategories.map(c => (
                  <CommandItem key={c.slug} value={c.name} onSelect={() => setParams({ wall: c.slug })}>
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
          <Button variant="link" className="px-0 h-auto text-primary font-medium">
            <Badge variant="secondary" className="px-3 py-1 text-primary bg-primary/10 hover:bg-primary/15">
              <MapPin className="h-4 w-4 mr-1" />
              {city || 'All Cities'}
            </Badge>
          </Button>
        </PopoverTrigger>
        <PopoverContent className="p-0 w-80">
            <CityPicker country={country} />
        </PopoverContent>
      </Popover>
    </div>
  );
}
