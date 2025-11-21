//src/app/create/page.tsx
import AppLayout from '@/components/layout/AppLayout';
import { HatGlasses } from 'lucide-react';
import CreateGroupLauncher from "@/features/groups/components/CreateGroupLauncher";

/* eslint-disable tailwindcss/classnames-order */
export default function CreatePage() {
  return (
    <AppLayout>
      <div className="py-6">
        <header className="mb-8 text-center">
        <h1 className="flex flex-col items-center mb-2 text-2xl md:text-2xl font-headline font-bold">
          <HatGlasses className="mr-3 size-8 text-primary" />
            Become a host
          </h1>
          <p className="text-lg text-muted-foreground">
          Create a venture or squad.
        </p>
        </header>
        <CreateGroupLauncher/>
      </div>
    </AppLayout>
  );
}
