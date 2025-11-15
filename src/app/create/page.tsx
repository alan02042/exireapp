//src/app/create/page.tsx
import AppLayout from '@/components/layout/AppLayout';
import { HatGlasses } from 'lucide-react';
import CreateGroupLauncher from "@/features/groups/components/CreateGroupLauncher";

export default function CreatePage() {
  return (
    <AppLayout>
      <div className="py-6">
        <header className="mb-8 text-center">
          <h1 className="text-2xl md:text-2xl font-bold font-headline mb-2 flex flex-col items-center inline-center">
            <HatGlasses className="w-8 h-8 mr-3 text-primary"/>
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
