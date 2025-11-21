//src/components/walls/WallPinButton.tsx
/* eslint-disable tailwindcss/classnames-order */
'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth';
import { Pin, PinOff } from 'lucide-react';
import { useOptimisticUpdate } from '@/hooks/use-optimistic-update';

interface WallPinButtonProps {
  wallSlug: string;
}

export function WallPinButton({ wallSlug }: WallPinButtonProps) {
  const { currentUser, updateCurrentUser } = useAuth();
  const { optimisticUpdate } = useOptimisticUpdate();
  const [isPinned, setIsPinned] = useState(false);

  useEffect(() => {
    if (!currentUser) return;
    setIsPinned(currentUser.pinnedWallSlugs?.includes(wallSlug) ?? false);
  }, [currentUser, wallSlug]);

  const togglePin = async () => {
    if (!currentUser) return;

    const method = isPinned ? 'DELETE' : 'POST';
    const newPinnedWallSlugs = isPinned
      ? currentUser.pinnedWallSlugs?.filter(slug => slug !== wallSlug)
      : [...(currentUser.pinnedWallSlugs || []), wallSlug];

    await optimisticUpdate(
      () => {
        // Apply optimistic update to local state
        updateCurrentUser({ pinnedWallSlugs: newPinnedWallSlugs });
        setIsPinned(!isPinned);
      },
      async () => {
        // Server action
        const res = await fetch(`/api/walls/pins/${wallSlug}`, { method });
        if (!res.ok) {
          throw new Error(`Failed to ${isPinned ? 'unpin' : 'pin'} wall.`);
        }
        return res.json();
      },
      () => {
        // Rollback optimistic update on error
        updateCurrentUser({ pinnedWallSlugs: currentUser.pinnedWallSlugs });
        setIsPinned(isPinned);
      },
      {
        loadingMessage: isPinned ? 'Unpinning wall...' : 'Pinning wall...',
        successMessage: isPinned ? 'Wall unpinned!' : 'Wall pinned!',
        errorMessage: isPinned ? 'Failed to unpin wall.' : 'Failed to pin wall.',
      }
    );
  };

  if (!currentUser) return null;

  return (
    <button
      onClick={togglePin}
      className={`text-lg ${isPinned ? 'text-blue-600' : 'text-primary'} hover:scale-105 transition-transform`}
      title={isPinned ? 'Unpin' : 'Pin'}
    >
      {isPinned ? <PinOff className="size-4" /> : <Pin className="size-4" />}
    </button>
  );  
}
