// src/components/walls/WallFollowButton.tsx
'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { Plus, Check } from 'lucide-react';
import { useOptimisticUpdate } from '@/hooks/use-optimistic-update';

interface WallFollowButtonProps {
  wallSlug: string;
}

export function WallFollowButton({ wallSlug }: WallFollowButtonProps) {
  const { currentUser, updateCurrentUser } = useAuth();
  const { optimisticUpdate } = useOptimisticUpdate();
  const [isFollowing, setIsFollowing] = useState(false);

  // Initial fetch for follow status
  useEffect(() => {
    async function fetchFollowStatus() {
      if (!currentUser) return;
      try {
        const res = await fetch(`/api/walls/following/${wallSlug}`);
        if (res.ok) {
          const data = await res.json();
          setIsFollowing(data.following);
        }
      } catch (error) {
        console.error("Failed to fetch follow status:", error);
      }
    }
    fetchFollowStatus();
  }, [currentUser, wallSlug]);

  const toggleFollow = async () => {
    if (!currentUser) return;

    const method = isFollowing ? 'DELETE' : 'POST';
    const newFollowedSlugs = isFollowing
      ? currentUser.followedWallSlugs?.filter(slug => slug !== wallSlug) ?? []
      : [...(currentUser.followedWallSlugs || []), wallSlug];

    await optimisticUpdate(
      () => {
        // ✅ Apply optimistic updates
        updateCurrentUser({ followedWallSlugs: newFollowedSlugs });
        setIsFollowing(prev => !prev);
      },
      async () => {
        // ✅ Server action
        const res = await fetch(`/api/walls/following/${wallSlug}`, { method });
        if (!res.ok) {
          throw new Error(`Failed to ${isFollowing ? 'unfollow' : 'follow'} wall.`);
        }
        return res.json();
      },
      () => {
        // ✅ Rollback if server fails
        updateCurrentUser({ followedWallSlugs: currentUser.followedWallSlugs });
        setIsFollowing(isFollowing);
      },
      {
        loadingMessage: isFollowing ? 'Unfollowing wall...' : 'Following wall...',
        successMessage: isFollowing ? 'Wall unfollowed!' : 'Wall followed!',
        errorMessage: isFollowing ? 'Failed to unfollow wall.' : 'Failed to follow wall.',
      }
    );
  };

  if (!currentUser) return null;

  return (
    <button
      onClick={toggleFollow}
      className={`flex items-center gap-2 px-3 py-1 rounded-md border text-sm font-medium transition-colors
        ${isFollowing 
          ? 'bg-blue-50 border-blue-500 text-blue-600 hover:bg-blue-100' 
          : 'bg-background border-primary text-primary hover:bg-accent/10'
        }`}
      title={isFollowing ? 'Unfollow' : 'Follow'}
    >
      {isFollowing ? (
        <>
          <Check className="w-4 h-4" />
          <span>Following</span>
        </>
      ) : (
        <>
          <Plus className="w-4 h-4" />
          <span>Follow</span>
        </>
      )}
    </button>
  );
}
