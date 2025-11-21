//src/app/manage/page.tsx
/* eslint-disable tailwindcss/classnames-order */
'use client';

import AppLayout from '@/components/layout/AppLayout';
import { GroupManager } from '@/components/GroupManager';

export default function ManagePage() {
  return (
    <AppLayout>
      <div className="container mx-auto p-4">
        <header className="mb-8 text-center">
          <p className="text-1xl text-muted-foreground">Manage your squads and ventures.</p>
        </header>

        <div className="max-w-4xl mx-auto">
          <GroupManager />
        </div>
      </div>
    </AppLayout>
  );
}
