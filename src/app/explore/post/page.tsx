// src/app/explore/post/page.tsx
import AppLayout from '@/components/layout/AppLayout';
import CreateExploreEventGate from '@/features/explore/CreateExploreEventGate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function ExplorePostPage() {
  return (
    <AppLayout>
      <CreateExploreEventGate />
    </AppLayout>
  );
}
