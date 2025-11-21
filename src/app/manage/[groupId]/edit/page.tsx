// src/app/squads/[groupId]/edit/page.tsx
/* eslint-disable tailwindcss/classnames-order */
'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import AppLayout from '@/components/layout/AppLayout';
import { Button } from '@/components/ui/button';
import { AlertTriangle, Loader2 } from 'lucide-react';
import EditGroupPageClient from './EditGroupPageClient';
import { isGroupAdmin } from '@/services/group-service';

type AuthStatus = 'checking' | 'unauthorized' | 'authorized';

function getId(u: any): string | null {
  return (u?.id as string) ?? (u?.uid as string) ?? null;
}

export default function EditGroupPage({ params }: { params: { groupId: string } }) {
  const { groupId } = params;
  const { user, loading } = useAuth();
  const router = useRouter();
  const [status, setStatus] = useState<AuthStatus>('checking');

  useEffect(() => {
    let cancelled = false;

    async function run() {
      if (loading) return;

      const id = getId(user);
      if (!id) {
        // not signed in → go to login
        router.replace('/auth/login');
        return;
      }

      try {
        const isAdmin = await isGroupAdmin(groupId, id);
        if (!cancelled) setStatus(isAdmin ? 'authorized' : 'unauthorized');
      } catch (err) {
        console.error('Error checking admin status:', err);
        if (!cancelled) setStatus('unauthorized');
      }
    }

    run();
    return () => {
      cancelled = true;
    };
  }, [groupId, user, loading, router]);

  if (status === 'checking') {
    return (
      <AppLayout>
        <div className="container mx-auto py-8 px-4 text-center">
          <Loader2 className="size-8 mx-auto mb-2 animate-spin text-primary" />
          <p>Checking permissions...</p>
        </div>
      </AppLayout>
    );
  }

  if (status === 'unauthorized') {
    return (
      <AppLayout>
        <div className="container mx-auto py-8 px-4 text-center">
          <AlertTriangle className="size-8 mx-auto mb-2 text-destructive" />
          <h1 className="text-2xl font-bold">Access Denied</h1>
          <p>You are not authorized to edit this group.</p>
          <Button onClick={() => router.back()} className="mt-4">
            Go Back
          </Button>
        </div>
      </AppLayout>
    );
  }

  return <EditGroupPageClient groupId={groupId} />;
}
