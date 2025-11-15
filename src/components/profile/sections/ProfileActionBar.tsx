// src/components/profile/sections/ProfileActionBar.tsx
'use client';

import { Button } from '@/components/ui/button';
import type { ProfileType, ProfileViewMode } from '@/types/profile';
import type { UserProfile } from '@/types/user';
import Link from 'next/link';
import { FollowButton } from '@/components/profile/FollowButton';
import { MessageButton } from '@/components/profile/MessageButton';
import { SquarePen, CirclePlus, LayoutDashboard  } from 'lucide-react'

type ActionModel =
  | { primary: { kind: 'edit-profile' }; secondary: { kind: 'create-event' } } // self+business
  | { primary: { kind: 'edit-profile' }; secondary: { kind: 'manage' } }       // self+personal
  | { primary: { kind: 'message' };       secondary: { kind: 'follow' } };      // other


export type ProfileActionBarProps = {
  viewMode: ProfileViewMode; // 'self' | 'other'
  profileType: ProfileType;  // 'business' | 'personal'
  profileUserId: string;
  onMessage?: () => void; // optional override
  className?: string;
  model: ActionModel;
};

export function ProfileActionBar({
  viewMode,
  profileType,
  profileUserId,
  onMessage,
  className,
}: ProfileActionBarProps) {
  if (viewMode === 'self') {
    if (profileType === 'business') {
      return (
        <div className={className + ' flex gap-2 '}>
          <Link href="/settings">
            <Button>
              <SquarePen className="h-4 w-4 mr-0.5" />
              Edit profile
            </Button>
          </Link>
          <Link href="/create">
            <Button>
              <CirclePlus className="h-4 w-4 mr-0.5" />
              Create event
            </Button>
          </Link>
        </div>
      );
    }
    return (
      <div className={className + ' flex gap-2'}>
        <Link href="/settings">
          <Button>
            <SquarePen className="h-4 w-4 mr-0.5" />
            Edit profile
          </Button>
        </Link>
        <Link href="/manage">
          <Button>
            <LayoutDashboard className="h-4 w-4 mr-0.5" />
            Manage
          </Button>
        </Link>
      </div>
    );
  }

  // other viewing
  return (
    <div className={className + ' flex gap-2'}>
      <MessageButton userId={profileUserId} onMessage={onMessage} />
      <FollowButton targetUserId={profileUserId} />
    </div>
  );
}
