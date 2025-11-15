// src/components/events/SponsoredToggle.tsx
'use client';

import { useId } from 'react';
import { useClaims } from '@/lib/use-claims';

export function SponsoredToggle({
  value,
  onChange,
}: {
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  const id = useId();
  const { loading, canCreateSponsored } = useClaims();

  if (loading) return null;

  const disabled = !canCreateSponsored;

  return (
    <label
      htmlFor={id}
      className="flex items-center gap-2 cursor-pointer select-none"
      title={disabled ? 'Requires admin or canCreateSponsoredPosts capability' : 'Mark this event as sponsored'}
    >
      <input
        id={id}
        type="checkbox"
        checked={value && !disabled}
        disabled={disabled}
        onChange={(e) => {
          if (!disabled) onChange(e.target.checked);
        }}
        className="cursor-pointer disabled:cursor-not-allowed"
        data-testid="sponsored-toggle"
        aria-disabled={disabled}
        aria-describedby={disabled ? `${id}-hint` : undefined}
      />
      <span className="text-sm">
        Sponsored
        {disabled && (
          <em id={`${id}-hint`} className="ml-2 text-xs text-muted-foreground">
            requires admin or canCreateSponsoredPosts
          </em>
        )}
      </span>
    </label>
  );
}
