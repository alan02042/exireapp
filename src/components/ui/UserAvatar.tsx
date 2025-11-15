// src/components/ui/UserAvatar.tsx
'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import type { UserProfile } from '@/types/user';

export type UserAvatarProps = {
  /** Minimal user slice to avoid circular types */
  user?: Pick<UserProfile, 'name' | 'avatarUrl' | 'photoURL'> | null;
  /** Optional explicit src override (takes precedence over user.avatarUrl/photoURL) */
  src?: string | null;
  /** Alt text override */
  alt?: string | null;
  /** Visual size token */
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  /** Corner style */
  shape?: 'round' | 'soft';
  /** Native loading hint for <img> */
  loading?: 'eager' | 'lazy';
  /** Extra classes */
  className?: string;
};

const SIZE = {
  xs: 'h-6  w-6  text-[10px]', 
  sm: 'h-8  w-8  text-[11px]', 
  md: 'h-10 w-10 text-[12px]', 
  lg: 'h-12 w-12 text-[14px]',
  xl: 'h-16 w-16 text-[18px]', 
  '2xl': 'h-20 w-20 text-[18px]',
} as const;

function initialsFromName(name?: string | null): string {
  const s = (name || '').trim();
  if (!s) return '🙂';
  const parts = s.split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? parts[parts.length - 1]?.[0] ?? '' : '';
  return (first + last).toUpperCase() || s.slice(0, 2).toUpperCase();
}

export function UserAvatar({
  user,
  src,
  alt,
  size = 'md',
  shape = 'soft',
  loading = 'lazy',
  className,
}: UserAvatarProps) {
  const imageSrc = src ?? user?.avatarUrl ?? user?.photoURL ?? null;
  const displayAlt = alt ?? user?.name ?? 'User avatar';
  const sizeClasses = SIZE[size] ?? SIZE.md;

  return (
    <Avatar shape={shape} className={cn('shrink-0', sizeClasses, className)}>
      {imageSrc ? (
        <AvatarImage
          src={imageSrc}
          alt={displayAlt}
          className="object-cover"
          loading={loading}
          decoding="async"
          referrerPolicy="no-referrer"
        />
      ) : null}
      <AvatarFallback shape={shape} aria-label={displayAlt}>
        {initialsFromName(user?.name)}
      </AvatarFallback>
    </Avatar>
  );
}
