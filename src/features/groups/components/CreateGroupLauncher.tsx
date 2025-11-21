// src/features/groups/components/CreateGroupLauncher.tsx
'use client';

import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogClose } from '@/components/ui/dialog';
import { ChevronLeft, Users, Backpack } from 'lucide-react';
import { cn } from '@/lib/utils';
import { CreateGroupForm } from './CreateGroupForm';

function DialogSheet({
  open,
  onOpenChange,
  title,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          // MOBILE: full-bleed sheet
          'fixed inset-0 m-0 h-svh w-svw max-w-none rounded-none bg-background p-0',
          'grid grid-rows-[auto,1fr] translate-x-0 translate-y-0',
          // DESKTOP: centered dialog
          'sm:static sm:inset-auto sm:size-auto sm:max-w-2xl sm:rounded-xl sm:shadow-lg',
          'sm:top-1/2 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2'
        )}
        style={{ height: '100dvh' }}
      >
        {/* Sticky header with Back on mobile */}
        <DialogHeader className="sticky top-0 z-10 border-b bg-background p-4 sm:px-6">
          <div className="flex items-center gap-2">
            <DialogClose asChild>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="-ml-2 rounded-[12px] focus-visible:ring-2 focus-visible:ring-blue-500 sm:hidden"
                aria-label="Back"
              >
                <ChevronLeft className="size-5" />
              </Button>
            </DialogClose>
            <DialogTitle className="sm:mx-auto">{title}</DialogTitle>
          </div>
        </DialogHeader>

        {/* Scrollable content */}
        <div
          className={cn(
            'min-h-0 overflow-y-auto px-4 sm:px-6',
            // Add bottom padding that accounts for safe-area + some space for CTA/footer areas
            'pb-[calc(env(safe-area-inset-bottom)+6rem)] sm:pb-6'
          )}
        >
          {children}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function CreateGroupLauncher() {
  const [openVenture, setOpenVenture] = useState(false);
  const [openSquad, setOpenSquad] = useState(false);

  return (
    <div className="space-y-2">
      {/* Two big buttons */}
      <div className="grid grid-cols-2 gap-1">
        <Button
          onClick={() => setOpenVenture(true)}
          className="h-10 rounded-[12px] font-medium focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <Backpack className="mr-1 size-5" />
          Create Venture
        </Button>
        <Button
          variant="outline"
          onClick={() => setOpenSquad(true)}
          className="h-10 rounded-[12px] font-medium focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <Users className="mr-1 size-5" />
          Create Squad
        </Button>
      </div>

      {/* Venture dialog */}
      <DialogSheet open={openVenture} onOpenChange={setOpenVenture} title="Create a Venture">
        <CreateGroupForm
          compact
          showModeSwitch={false}
          initial={{ groupType: 'venture' }}
          onSuccess={() => setOpenVenture(false)}
        />
      </DialogSheet>

      {/* Squad dialog */}
      <DialogSheet open={openSquad} onOpenChange={setOpenSquad} title="Create a Squad">
        <CreateGroupForm
          compact
          showModeSwitch={false}
          initial={{ groupType: 'squad' }}
          onSuccess={() => setOpenSquad(false)}
        />
      </DialogSheet>
    </div>
  );
}
