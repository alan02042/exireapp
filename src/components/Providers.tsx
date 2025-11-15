// src/components/Providers.tsx
'use client';

import { AuthProvider, useAuth } from '@/lib/auth';
import { APIProvider } from '@vis.gl/react-google-maps';
import { ThemeProvider } from 'next-themes';
import { Toaster } from '@/components/ui/toaster';
import { UIStoreProvider } from '@/store/ui-store-provider';
import React from 'react';
import { Loader2 } from 'lucide-react';

/** Replace with your brand mark if you like */
function AuthSplash() {
  return (
    <div
      className="grid min-h-screen place-items-center bg-background text-foreground"
      role="status"
      aria-busy="true"
    >
      <div className="flex items-center gap-3">
        <Loader2 className="h-6 w-6 animate-spin" />
        <span className="text-sm">Preparing your session…</span>
      </div>
    </div>
  );
}

/** Only gates rendering until auth is initialized. No redirects here. */
function AuthLoader({ children }: { children: React.ReactNode }) {
  const { loading, authReady } = useAuth();
  if (loading || !authReady) return <AuthSplash />;
  return <>{children}</>;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const mapsApiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() || '';

  const app = (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      storageKey="exire-theme"
    >
      <AuthProvider>
        <AuthLoader>{children}</AuthLoader>
      </AuthProvider>
      <Toaster />
    </ThemeProvider>
  );

  return (
    <UIStoreProvider>
      {/* Keep tree shape stable; wrap in APIProvider either way */}
      <APIProvider apiKey={mapsApiKey || 'DUMMY'}>
        {app}
      </APIProvider>
    </UIStoreProvider>
  );
}
