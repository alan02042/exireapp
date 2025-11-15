// src/components/compose/GlobalComposer.tsx
'use client';

import * as React from 'react';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ChevronLeft } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { CreatePostForm } from '@/components/feed/CreatePostForm';
import { VisuallyHidden } from '@radix-ui/react-visually-hidden';

export function GlobalComposer() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const { currentUser, loading } = useAuth();

  // Open when ?compose=1
  const isOpen = search.get('compose') === '1';

  // Preserve any other params when closing (remove only compose)
  const close = () => {
    const params = new URLSearchParams(search?.toString());
    params.delete('compose');
    const q = params.toString();
    router.replace(q ? `${pathname}?${q}` : pathname, { scroll: false });
  };

  // Optional: allow ?wall=slug to prefill associated wall
  const associatedWallSlug = search.get('wall') ?? (() => {
    // fallback: infer from path /walls/[slug]
    const segs = (pathname || '').split('/').filter(Boolean);
    return segs[0] === 'walls' && segs[1] ? segs[1] : undefined;
  })();

  const titleId = React.useId();

  return (
    <Dialog open={isOpen} onOpenChange={(o) => !o && close()}>
      <DialogContent
        aria-describedby={undefined}
        aria-labelledby={titleId}
        className={[
          // mobile: full-screen sheet
          'p-0 fixed inset-0 m-0 w-[100svw] h-[100dvh] max-w-none rounded-none',
          'grid grid-rows-[auto,1fr]',
          // desktop: centered modal
          'sm:inset-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2',
          'sm:rounded-2xl sm:border sm:shadow-lg sm:w-[min(90vw,640px)] sm:h-auto',
        ].join(' ')}
      >
        {/* A11y title, visually hidden but announced by SR */}
        <VisuallyHidden>
          <DialogTitle id={titleId}>Create post</DialogTitle>
        </VisuallyHidden>

        {/* Header row */}
        <div className="sticky top-0 z-10 flex h-12 items-center justify-between border-b bg-background px-2">
          <Button variant="ghost" size="xs" onClick={close} className="-ml-1">
            <ChevronLeft className="h-5 w-5" />
            <span className="sr-only">Close composer</span>
          </Button>
          <div className="text-sm font-semibold">Create post</div>
          <div className="w-9" />
        </div>

        {/* Body */}
        <div className="p-4 pb-[calc(env(safe-area-inset-bottom)+16px)]">
          {loading ? (
            <div className="h-24 rounded-lg bg-muted animate-pulse" />
          ) : currentUser ? (
            <CreatePostForm
              currentUser={currentUser}
              variant="modal"
              autoFocus
              onCreated={close}
              // If your form supports it, prefill the wall/category
              associatedWall={associatedWallSlug}
            />
          ) : (
            <div className="text-sm text-muted-foreground">
              Please sign in to create a post.
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
