//src/components/explore/SavedExploreEventsPopover.tsx
'use client';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Bookmark } from 'lucide-react';
import { SavedExploreEventsPanel } from './SavedExploreEventsPanel';

export function SavedExploreEventsPopover() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" className="inline-flex items-center rounded-md border px-3 py-2 text-sm hover:bg-accent" variant="outline">
          <Bookmark className="w-4 h-4 mr-2" />
          Saved
        </Button>
      </PopoverTrigger>
      <PopoverContent className="p-3">
        <SavedExploreEventsPanel variant="popover" />
      </PopoverContent>
    </Popover>
  );
}
