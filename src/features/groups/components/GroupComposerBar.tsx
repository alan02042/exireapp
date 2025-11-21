// src/features/groups/components/GroupComposerBar.tsx
'use client';

import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogClose } from '@/components/ui/dialog';
import { ChevronLeft, Users, Tent, Plus, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { CreateGroupForm, type CreateGroupInitial } from '@/features/groups/components/CreateGroupForm';
import { useRouter, usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

type Props = {
  associatedWallSlug?: string;
  defaultMode?: 'venture' | 'squad';
  className?: string;
};

export default function GroupComposerBar({
  associatedWallSlug,
  defaultMode = 'venture',
  className,
}: Props) {
  const { user, loading } = useAuth();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'venture' | 'squad'>(defaultMode);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    setMode(defaultMode);
  }, [defaultMode]);

  const initial: CreateGroupInitial = useMemo(
    () => ({
      groupType: mode,
      associatedWall: associatedWallSlug ?? '',
    }),
    [mode, associatedWallSlug]
  );

  const onClickCompose = () => {
    if (!user && !loading) {
      const params = new URLSearchParams();
      if (pathname) params.set('next', pathname);
      params.set('preferredMode', mode);
      if (associatedWallSlug) params.set('wall', associatedWallSlug);
      router.push(`/auth/login?${params.toString()}`);
      return;
    }
    setOpen(true);
  };

  const onSuccess = (groupId: string) => {
    setOpen(false);
    router.push(mode === 'squad' ? `/squads/${groupId}` : `/ventures/${groupId}`);
  };

  return (
    <>
      <Card className={cn('border-muted/60 shadow-sm', className)}>
        <CardContent className="p-3 md:p-3">
          <div className="flex items-center gap-3">
            {/* Soft-square icon tile */}
            <div className="flex size-9 shrink-0 items-center justify-center rounded-[12px] border border-primary/40 bg-muted/40">
              <Sparkles className="size-5 text-primary" />
            </div>

            {/* Composer button */}
            <Button
              variant="outline"
              className="flex-1 justify-start rounded-[12px] text-muted-foreground focus-visible:ring-2 focus-visible:ring-blue-500"
              onClick={onClickCompose}
              disabled={loading}
              aria-label={mode === 'squad' ? 'Quick start a squad' : 'Quick plan a venture'}
            >
              <Plus className="mr-2 size-4" />
              {mode === 'squad' ? 'Start a squad…' : 'Plan a venture…'}
            </Button>

            {/* Mode toggles */}
            <div className="hidden items-center gap-1 sm:flex">
              <Button
                variant={mode === 'venture' ? 'default' : 'secondary'}
                size="sm"
                className="rounded-[12px] focus-visible:ring-2 focus-visible:ring-blue-500"
                onClick={() => setMode('venture')}
                aria-pressed={mode === 'venture'}
              >
                <Tent className="mr-1 size-4" /> Venture
              </Button>
              <Button
                variant={mode === 'squad' ? 'default' : 'secondary'}
                size="sm"
                className="rounded-[12px] focus-visible:ring-2 focus-visible:ring-blue-500"
                onClick={() => setMode('squad')}
                aria-pressed={mode === 'squad'}
              >
                <Users className="mr-1 size-4" /> Squad
              </Button>
            </div>
          </div>

          {!!associatedWallSlug && (
            <div className="mt-2 pl-10">
              <Badge variant="secondary">#{associatedWallSlug}</Badge>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          aria-describedby={undefined}
          className={cn(
            // base mobile sheet: full-screen
            'fixed inset-0 m-0 h-svh w-svw max-w-none rounded-none bg-background p-0',
            'grid grid-rows-[auto,1fr] translate-x-0 translate-y-0',
            // desktop dialog
            'sm:static sm:inset-auto sm:size-auto sm:max-w-lg sm:rounded-xl sm:shadow-lg',
            'sm:top-1/2 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2'
          )}
          style={{ height: '100dvh' }}
        >
          {/* Sticky header */}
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

              <DialogTitle className="flex items-center gap-2 sm:mx-auto">
                {mode === 'squad' ? <Users className="size-5" /> : <Tent className="size-5" />}
                {mode === 'squad' ? 'Start a Squad' : 'Plan a Venture'}
              </DialogTitle>
            </div>
          </DialogHeader>

          {/* Scrollable content */}
          <div className="min-h-0 overflow-y-auto px-4 pb-[env(safe-area-inset-bottom)] sm:px-6 sm:pb-6">
            <CreateGroupForm initial={initial} compact onSuccess={onSuccess} />
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
