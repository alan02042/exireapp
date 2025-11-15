// src/components/profile/VerifiedBadge.tsx
'use client';

import { CheckCircle2 } from 'lucide-react';

export function VerifiedBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 text-primary px-2 py-0.5 text-xs">
      <CheckCircle2 className="h-3.5 w-3.5" />
      Verified
    </span>
  );
}
