// src/features/explore/CreateExploreEventGate.tsx
/* eslint-disable tailwindcss/classnames-order */
'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';             // provides { currentUser, loading, signOut }
import { useClaims } from '@/lib/use-claims';      // provides { claims, canPostEvents }
import type { UserProfile } from '@/types/user';

const CreateExploreEvent = React.lazy(() =>
  import('../events/CreateExploreEvent').then(m => ({ default: m.CreateExploreEvent }))
);

function SuspenseBox({ children, text }: { children: React.ReactNode; text: string }) {
  return <React.Suspense fallback={<div className="text-sm text-muted-foreground">{text}</div>}>{children}</React.Suspense>;
}

function VerifyBusinessPrompt() {
  const router = useRouter();
  return (
    <div className="max-w-md mx-auto text-center space-y-4 py-10">
      <h2 className="text-xl font-semibold">Verify your business</h2>
      <p className="text-muted-foreground">
        Business verification is required before posting on Explore.
      </p>
      <Button className="rounded-[12px]" onClick={() => router.push('/business/apply')}>
        Start verification
      </Button>
    </div>
  );
}

export default function CreateExploreEventGate() {
  const router = useRouter();
  const { currentUser, loading, signOut } = useAuth();
  const { claims, canPostEvents } = useClaims();

  // While auth context is resolving
  if (loading) return <div className="text-sm text-muted-foreground">Checking your session…</div>;

  // Not logged in → go to login (preserve return)
  if (!currentUser) {
    return (
      <div className="max-w-md mx-auto text-center space-y-4 py-10">
        <h2 className="text-xl font-semibold">Post an event</h2>
        <p className="text-muted-foreground">Please log in to continue.</p>
        <Button className="rounded-[12px]" onClick={() => router.push('/auth/login?next=/explore/post')}>
          Log in
        </Button>
      </div>
    );
  }

  // Read role flags
  const roles: string[] = Array.isArray((claims as any)?.roles) ? (claims as any).roles : [];
  const role: string | undefined = (claims as any)?.role;
  const isBusiness = roles.includes('business') || role === 'business';

  // PERSONAL account → force switch to business signup
  if (!isBusiness) {
    const goToBusinessSignup = async () => {
      await signOut(); // ensure separate account/UID
      router.push('/auth/login?type=business&redirect=/explore/post');
    };
    return (
      <div className="max-w-md mx-auto text-center space-y-4 py-10">
        <h2 className="text-xl font-semibold">Post on Explore</h2>
        <p className="text-muted-foreground">
          To post events on Explore, login or signup with a business account.
        </p>
        <div className="flex gap-2 justify-center">
          <Button className="rounded-[12px]" onClick={goToBusinessSignup}>
            Log in
          </Button>
          <Button variant="outline" className="rounded-[12px]" onClick={() => router.push('/explore')}>
            Back to Explore
          </Button>
        </div>
      </div>
    );
  }

  // BUSINESS but not allowed (not verified / lacking capability) → verify prompt
  if (!canPostEvents) {
    return <VerifyBusinessPrompt />;
  }

  // BUSINESS + allowed → render composer
  // currentUser here should already be the business account's profile (your auth provider supplies it)
  return (
    <SuspenseBox text="Loading event form…">
      <CreateExploreEvent currentUser={currentUser as UserProfile} />
    </SuspenseBox>
  );
}
