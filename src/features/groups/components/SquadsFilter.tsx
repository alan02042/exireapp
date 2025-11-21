// src/features/groups/components/SquadsFilter.tsx
'use client';

import { useState, useEffect } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Info } from 'lucide-react';
import { LocationAutocomplete } from '@/components/ui/LocationAutocomplete';
import { useSearchParams, useRouter, usePathname } from 'next/navigation';
import { WallCategory } from '@/types/wall';
import { useAuth } from '@/lib/auth';

interface SquadsFilterProps {
  wallCategories: WallCategory[];
}

export function SquadsFilter({ wallCategories }: SquadsFilterProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { currentUser } = useAuth();

  const [selectedActivity, setSelectedActivity] = useState(searchParams.get('activity') || 'all');
  const [cityFilter, setCityFilter] = useState(searchParams.get('city') || '');
  const [currentUserCity, setCurrentUserCity] = useState('');

  useEffect(() => {
    if (currentUser?.city) {
      setCurrentUserCity(currentUser.city);
      if (!cityFilter) {
        setCityFilter(currentUser.city);
      }
    }
  }, [currentUser, cityFilter]);

  useEffect(() => {
    const params = new URLSearchParams();
    if (selectedActivity !== 'all') {
      params.set('activity', selectedActivity);
    }
    if (cityFilter) {
      params.set('city', cityFilter);
    }
    router.replace(`${pathname}?${params.toString()}`);
  }, [selectedActivity, cityFilter, pathname, router]);

  return (
    <div className="space-y-3 md:space-y-4">
      <div className="grid grid-cols-1 items-end gap-3 md:grid-cols-2 md:gap-4">
        <div>
          <Label
            htmlFor="activity-filter-squads"
            className="mb-1 text-xs font-medium"
          >
            Wall Category
          </Label>
          <Select
            value={selectedActivity}
            onValueChange={setSelectedActivity}
          >
            <SelectTrigger id="activity-filter-squads" className="h-9 w-full text-sm">
              <SelectValue placeholder="Select category" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Categories</SelectItem>
              {wallCategories.map((category) => (
                <SelectItem key={category.name} value={category.name.toLowerCase()}>
                  {category.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <Label
            htmlFor="location-filter-squads"
            className="mb-1 text-xs font-medium"
          >
            City
          </Label>
          <LocationAutocomplete
            value={cityFilter}
            onChange={(value) => setCityFilter(value)}
            placeholder="E.g., Calgary"
            className="h-9 text-sm"
          />
        </div>
      </div>

      {currentUserCity &&
        (cityFilter === '' ||
          cityFilter.toLowerCase() === currentUserCity.toLowerCase()) && (
          <p className="flex items-center justify-center pt-1 text-center text-xs text-muted-foreground">
            <Info className="shrink-0 mr-1.5 size-3 text-primary" />
            <span>Showing squads near you. Use filters to explore.</span>
          </p>
        )}
    </div>
  );
}
