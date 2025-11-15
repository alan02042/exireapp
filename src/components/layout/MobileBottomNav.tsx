//src/components/layout/MobileBottomNav.tsx
'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import clsx from 'clsx';
import { HousePlug, DiamondPlus, UsersRound, LayoutDashboard, ChevronLeft, MessageCircleHeart } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogClose } from '@/components/ui/dialog';
import { CreatePostForm } from '@/components/feed/CreatePostForm';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { VisuallyHidden } from '@radix-ui/react-visually-hidden';

export function MobileBottomNav() {
  const pathname = usePathname();
  const search = useSearchParams();
  const router = useRouter();
  const { currentUser } = useAuth();

  // Active checks
  const isHome = pathname === '/' || pathname.startsWith('/feed',);
  const isGroups = pathname.startsWith('/squads') || pathname.startsWith('/ventures');
  const isMessages = pathname.startsWith('/messages')
  const isManage = pathname.startsWith('/manage');

  // Composer state from query param
  const isComposeParam = search.get('compose') === '1';
  const [open, setOpen] = useState(isComposeParam);
  useEffect(() => setOpen(isComposeParam), [isComposeParam]);

  const base =
    'inline-flex flex-col items-center justify-center gap-1 transition-transform transition-colors';
  const INACTIVE = 'text-black dark:text-white';
  const ACTIVE = 'text-primary scale-[1.06]';
  const ICON = 24;
  const STROKE_INACTIVE = 1.8;
  const STROKE_ACTIVE = 2.6;

  const setComposeInUrl = (next: boolean) => {
    const params = new URLSearchParams(search?.toString());
    if (next) params.set('compose', '1');
    else params.delete('compose');
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const openComposer = () => setComposeInUrl(true);

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    setComposeInUrl(next);
  };

  return (
    <>
      <nav className="fixed bottom-0 left-0 right-0 z-40 border-t bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 md:hidden">
        <div className="mx-auto grid max-w-7xl grid-cols-5 px-6 h-14 pb-[env(safe-area-inset-bottom)]">
          {/* Home */}
          <Link
            href="/"
            aria-label="Home"
            aria-current={isHome ? 'page' : undefined}
            className={clsx(base, isHome ? ACTIVE : INACTIVE)}
          >
            <HousePlug size={ICON} strokeWidth={isHome ? STROKE_ACTIVE : STROKE_INACTIVE} />
            <span className="sr-only">Home</span>
          </Link>

          {/* Groups */}
          <Link
            href="/squads"
            aria-label="Groups"
            aria-current={isGroups ? 'page' : undefined}
            className={clsx(base, isGroups ? ACTIVE : INACTIVE)}
          >
            <UsersRound size={ICON} strokeWidth={isGroups ? STROKE_ACTIVE : STROKE_INACTIVE} />
            <span className="sr-only">Groups</span>
          </Link>

          {/* Create */}
          <button
            type="button"
            onClick={openComposer}
            aria-label="Create Post"
            aria-pressed={open}
            className={clsx(base, open ? ACTIVE : INACTIVE)}
          >
            <DiamondPlus size={ICON} strokeWidth={open ? STROKE_ACTIVE : STROKE_INACTIVE} />
            <span className="sr-only">Create Post</span>
          </button>

          {/* messages */}
          <Link
            href="/messages"
            aria-label="Messages"
            aria-current={isGroups ? 'page' : undefined}
            className={clsx(base, isGroups ? ACTIVE : INACTIVE)}
          >
            <MessageCircleHeart size={ICON} strokeWidth={isGroups ? STROKE_ACTIVE : STROKE_INACTIVE} />
            <span className="sr-only">Messages</span>
          </Link>

          {/* Dashboard */}
          <Link
            href="/manage"
            aria-label="Dashboard"
            aria-current={isManage ? 'page' : undefined}
            className={clsx(base, isManage ? ACTIVE : INACTIVE)}
          >
            <LayoutDashboard size={ICON} strokeWidth={isManage ? STROKE_ACTIVE : STROKE_INACTIVE} />
            <span className="sr-only">Dashboard</span>
          </Link>
        </div>
      </nav>

      {/* Composer dialog */}
      <Dialog open={open} onOpenChange={handleOpenChange}>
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
          <VisuallyHidden>
            <DialogTitle>Create post</DialogTitle>
          </VisuallyHidden>

          <DialogHeader className="sticky top-0 z-10 bg-background px-4 py-4 sm:px-6 sm:pt-6 border-b">
            <div className="flex items-center gap-2">
              <DialogClose asChild>
                <button
                  type="button"
                  className="sm:hidden -ml-2 p-2 rounded-md hover:bg-muted"
                  aria-label="Back"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
              </DialogClose>
              <span className="flex items-center gap-2 sm:mx-auto font-medium">
                Create post
              </span>
            </div>
          </DialogHeader>

          <div className="min-h-0 overflow-y-auto px-4 pt-4 sm:pb-6 pb-[env(safe-area-inset-bottom)] overscroll-contain touch-pan-y">
            {currentUser ? (
              <CreatePostForm
                currentUser={currentUser}
                variant="modal"
                autoFocus
                associatedWall={search.get('wall') ?? undefined}
                onCreated={() => handleOpenChange(false)}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                Please sign in to create a post.
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
