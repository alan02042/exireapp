// src/app/auth/layout.tsx
import { Suspense, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface AuthLayoutProps {
  children: ReactNode;
}

function LoadingFallback() {
  return (
    <div
      className="flex min-h-[300px] items-center justify-center"
      role="status"
      aria-busy="true"
      aria-live="polite"
    >
      <Loader2 className="h-8 w-8 animate-spin text-primary" />
      <span className="sr-only">Loading…</span>
    </div>
  );
}

export default function AuthLayout({ children }: AuthLayoutProps) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-secondary/50 p-4">
      <main className="w-full max-w-md">
        <Suspense fallback={<LoadingFallback />}>{children}</Suspense>
      </main>
      <p className="mt-8 text-center text-sm text-muted-foreground">
        Exire: Go Out. Find Connections
      </p>
    </div>
  );
}
