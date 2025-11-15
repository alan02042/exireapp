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
  const { currentUser, user, loading } = useAuth();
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
      <Card className={cn('shadow-sm border-muted/60', className)}>
        <CardContent className="p-3 md:p-3">
          <div className="flex items-center gap-3">
            {/* Soft-square icon tile */}
            <div className="h-9 w-9 shrink-0 rounded-[12px] border border-primary/40 bg-muted/40 flex items-center justify-center">
              <Sparkles className="h-5 w-5 text-primary" />
            </div>

            {/* Composer button */}
            <Button
              variant="outline"
              className="flex-1 justify-start text-muted-foreground rounded-[12px] focus-visible:ring-2 focus-visible:ring-blue-500"
              onClick={onClickCompose}
              disabled={loading}
              aria-label={mode === 'squad' ? 'Quick start a squad' : 'Quick plan a venture'}
            >
              <Plus className="mr-2 h-4 w-4" />
              {mode === 'squad' ? 'Start a squad…' : 'Plan a venture…'}
            </Button>

            {/* Mode toggles */}
            <div className="hidden sm:flex items-center gap-1">
              <Button
                variant={mode === 'venture' ? 'default' : 'secondary'}
                size="sm"
                className="rounded-[12px] focus-visible:ring-2 focus-visible:ring-blue-500"
                onClick={() => setMode('venture')}
                aria-pressed={mode === 'venture'}
              >
                <Tent className="mr-1 h-4 w-4" /> Venture
              </Button>
              <Button
                variant={mode === 'squad' ? 'default' : 'secondary'}
                size="sm"
                className="rounded-[12px] focus-visible:ring-2 focus-visible:ring-blue-500"
                onClick={() => setMode('squad')}
                aria-pressed={mode === 'squad'}
              >
                <Users className="mr-1 h-4 w-4" /> Squad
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
            'p-0 fixed inset-0 m-0 bg-background w-[100svw] h-[100svh] max-w-none rounded-none',
            'translate-x-0 translate-y-0 grid grid-rows-[auto,1fr]',
            'sm:static sm:inset-auto sm:w-auto sm:h-auto sm:max-w-lg sm:rounded-xl sm:shadow-lg',
            'sm:top-1/2 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2'
          )}
          style={{ height: '100dvh' }}
        >
          {/* Sticky header */}
          <DialogHeader className="sticky top-0 z-10 bg-background px-4 py-4 sm:px-6 sm:pt-6 border-b">
            <div className="flex items-center gap-2">
              <DialogClose asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="sm:hidden -ml-2 rounded-[12px] focus-visible:ring-2 focus-visible:ring-blue-500"
                  aria-label="Back"
                >
                  <ChevronLeft className="h-5 w-5" />
                </Button>
              </DialogClose>

              <DialogTitle className="flex items-center gap-2 sm:mx-auto">
                {mode === 'squad' ? <Users className="h-5 w-5" /> : <Tent className="h-5 w-5" />}
                {mode === 'squad' ? 'Start a Squad' : 'Plan a Venture'}
              </DialogTitle>
            </div>
          </DialogHeader>

          {/* Scrollable content */}
          <div className="min-h-0 overflow-y-auto px-4 pb-[env(safe-area-inset-bottom)] pb-24 sm:px-6 sm:pb-6">
            <CreateGroupForm initial={initial} compact onSuccess={onSuccess} />
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
