// src/app/business/upgrade/page.tsx
'use client';

import dynamic from 'next/dynamic';
import { useAuth } from '@/lib/auth';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Suspense } from 'react';

const BusinessWizard = dynamic(
  () => import('@/features/business-applications/BusinessWizard').then(m => m.BusinessApplicationWizard),
  { ssr: false }
);

export default function UpgradePage() {
  const { user } = useAuth();
  const router = useRouter();

  // ✅ Optional redirect: if user is already approved, skip the wizard
  // useEffect(() => {
  //   if (user?.claims?.businessVerified || user?.claims?.canPostEvents) {
  //     router.replace('/events/new');
  //   }
  // }, [user, router]);

  if (!user) {
    return (
      <main className="max-w-xl mx-auto px-4 py-12 space-y-4">
        <h1 className="text-2xl font-semibold">Upgrade to Business Posting</h1>
        <p className="text-muted-foreground">
          Please sign in to apply for a business posting profile.
        </p>
        <Button onClick={() => router.push('/login')} className="rounded-[12px]">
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
