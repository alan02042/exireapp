// src/components/profile/FollowButton.tsx
'use client';

import { useEffect, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { isFollowing, followUser, unfollowUser } from '@/services/follow-service';
import { useAuth } from '@/lib/auth';
import { HeartPlus } from 'lucide-react'

export function FollowButton({ targetUserId }: { targetUserId: string }) {
  const { currentUser } = useAuth();
  const [following, setFollowing] = useState(false);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!currentUser?.id || !targetUserId) return;
      const f = await isFollowing(currentUser.id, targetUserId);
      if (!cancelled) setFollowing(f);
    })();
    return () => { cancelled = true; };
  }, [currentUser?.id, targetUserId]);

  if (!currentUser?.id || currentUser.id === targetUserId) return null;

  return following ? (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          await unfollowUser(currentUser.id, targetUserId);
          setFollowing(false);
        })
      }
    >
      Following
    </Button>
  ) : (
    <Button
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          await followUser(currentUser.id, targetUserId);
          setFollowing(true);
        })
      }
    >
      <HeartPlus className="h-4 w-4 mr-0.5" />
      Follow
    </Button>
  );
}
