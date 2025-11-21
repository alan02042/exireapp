// src/app/business/apply/page.tsx
'use client';

import dynamic from 'next/dynamic';
import { Suspense } from 'react';
import { useAuth } from '@/lib/auth';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';

const BusinessApplicationWizard = dynamic(
  () =>
    import('@/features/business-applications/BusinessWizard').then(
      (m) => m.BusinessApplicationWizard
    ),
  { ssr: false }
);

export default function ApplyBusinessPage() {
  const { user } = useAuth();
  const router = useRouter();

  if (!user) {
    return (
      // eslint-disable-next-line tailwindcss/classnames-order
      <main className="max-w-xl mx-auto px-4 py-12 space-y-4">
        <h1 className="text-2xl font-semibold">Apply for a Business Profile</h1>
        <p className="text-muted-foreground">
          Please sign in to submit your business application.
        </p>
        <Button
          onClick={() => router.push('/auth/login')}
          className="rounded-[12px]"
        >
          Sign in
        </Button>
      </main>
    );
  }

  return (
    <main className="px-4 py-8">
      <Suspense fallback={<div className="text-sm text-muted-foreground">Loading…</div>}>
        <BusinessApplicationWizard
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
