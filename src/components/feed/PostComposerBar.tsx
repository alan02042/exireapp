// src/components/feed/PostComposerBar.tsx
'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogClose,
} from '@/components/ui/dialog';
import { Image as ImageIcon, Feather, ChevronLeft } from 'lucide-react';
import { CreatePostForm } from '@/components/feed/CreatePostForm';
import { Card, CardContent } from '@/components/ui/card';

type Props = {
  className?: string;
  associatedWallSlug?: string;
};

export default function PostComposerBar({ className, associatedWallSlug }: Props) {
  const { currentUser } = useAuth();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Card className={cn('shadow-sm border-muted/60', className)}>
        <CardContent className="p-3 md:p-3">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 shrink-0 rounded-full border border-primary bg-muted/40 flex items-center justify-center">
              <Feather className="h-5 w-5 text-primary" />
            </div>

            <Button
              variant="outline"
              className="flex-1 justify-start text-muted-foreground rounded-full border border-primary"
              onClick={() => setOpen(true)}
              aria-label="Create a post"
            >
              <span>Share something or an adventure!</span>
            </Button>

            <Button
              variant="ghost"
              size="sm"
              className="hidden sm:inline-flex gap-2"
              onClick={() => setOpen(true)}
              aria-label="Add photo"
            >
              <ImageIcon className="h-5 w-5" />
              <span className="sr-only md:not-sr-only">Photo</span>
            </Button>
          </div>
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          // Let Radix attach aria-labelledby automatically from DialogTitle
          className={cn(
            // mobile: full-screen sheet
            'p-0 fixed inset-0 m-0 bg-background w-[100svw] h-[100svh] max-w-none rounded-none',
            'translate-x-0 translate-y-0 grid grid-rows-[auto,1fr]',
            // desktop modal
            'sm:static sm:inset-auto sm:w-auto sm:h-auto sm:max-w-lg sm:rounded-xl sm:shadow-lg',
            'sm:top-1/2 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2'
          )}
          style={{ height: '100dvh' }}
        >
          {/* Accessible name for the dialog, visually hidden */}
          <DialogTitle className="sr-only">Create post</DialogTitle>

          {/* Sticky header (visual only) */}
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

              {/* This visible label is decorative; keep it out of the a11y name */}
              <span className="flex items-center gap-2 sm:mx-auto" aria-hidden="true">
                Create post
              </span>
            </div>
          </DialogHeader>

          {/* Scrollable content */}
          <div className="min-h-0 overflow-y-auto px-4 pt-4 sm:pb-6 pb-[env(safe-area-inset-bottom)] overscroll-contain touch-pan-y">
            {currentUser ? (
              <CreatePostForm
                key={associatedWallSlug ?? 'global'}
                currentUser={currentUser}
                variant="modal"
                autoFocus
                associatedWall={associatedWallSlug}
                onCreated={() => setOpen(false)}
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
