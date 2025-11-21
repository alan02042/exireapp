// src/app/business/upgrade/page.tsx
'use client';

import dynamic from 'next/dynamic';
import { useAuth } from '@/lib/auth';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Suspense } from 'react';

const BusinessWizard = dynamic(
  () =>
    import('@/features/business-applications/BusinessWizard').then(
      (m) => m.BusinessApplicationWizard
    ),
  { ssr: false }
);

export default function UpgradePage() {
  const { user } = useAuth();
  const router = useRouter();

  if (!user) {
    return (
      // eslint-disable-next-line tailwindcss/classnames-order
      <main className="mx-auto max-w-xl px-4 py-12 space-y-4">
        <h1 className="text-2xl font-semibold">Upgrade to Business Posting</h1>
        <p className="text-muted-foreground">
          Please sign in to apply for a business posting profile.
        </p>
        <Button onClick={() => router.push('auth/login')} className="rounded-[12px]">
          Sign in
        </Button>
      </main>
    );
  }

  return (
    <main className="px-4 py-8">
      <Suspense fallback={<div className="text-sm text-muted-foreground">Loading…</div>}>
        <BusinessWizard
          currentUser={{
            id: user.uid,
            uid: user.uid,
            name: user.displayName ?? undefined,
            email: user.email ?? undefined,
          }}
        />
      </Suspense>
    </main>
  );
}
