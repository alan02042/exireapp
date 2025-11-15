// src/components/layout/AppLayout.tsx
'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { Header } from './Header';
import { Footer } from './Footer';
import { MobileBottomNav } from './MobileBottomNav';
import FeedWallsTabs from '@/components/nav/FeedWallsTabs';
import SquadVenturesTabs from '@/components/nav/SquadVenturesTabs';
import { GlobalComposer } from '@/components/compose/GlobalComposer';

interface AppLayoutProps {
  children: ReactNode;
  /** forwarded to FeedWallsTabs so it can show the mobile legend */
  currentUserCountry?: string;
}

/**
 * Global shell wrapper for all authenticated routes.
 * Provides header, mobile tabs, bottom nav, composer, and consistent padding.
 * Adjusted to better match the new Profile mock spacing (closer top padding, natural section gaps).
 */
export default function AppLayout({ children, currentUserCountry }: AppLayoutProps) {
  const pathname = usePathname() || '';
  const onAuthRoute = pathname.startsWith('/auth');

  const isMinimalPage =
    pathname.startsWith('/auth') ||
    pathname.startsWith('/legal') ||
    pathname.startsWith('/privacy') ||
    pathname.startsWith('/terms');

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      {/* ───────── HEADER ───────── */}
      {!isMinimalPage && <Header />}

      {/* ───────── MOBILE CONTEXTUAL TABS ───────── */}
      {!isMinimalPage && <FeedWallsTabs currentUserCountry={currentUserCountry} />}
      {!isMinimalPage && <SquadVenturesTabs />}

      {/* ───────── MAIN CONTENT ───────── */}
      <main
        className={`
          flex-1
          ${!isMinimalPage ? 'pt-1 sm:pt-1' : ''}
          pb-[calc(4rem+env(safe-area-inset-bottom))]
          bg-background
        `}
      >
        {/* Use tighter container width for pages like profile */}
        <div
          className={`
            mx-auto
            w-full
            ${pathname.startsWith('/profile') ? 'max-w-2xl' : 'max-w-7xl'}
            px-4 sm:px-6
          `}
        >
          {children}
        </div>
      </main>

      {/* ───────── GLOBAL COMPOSER / NAV / FOOTER ───────── */}
      {!isMinimalPage && <GlobalComposer />}
      {!isMinimalPage && <MobileBottomNav />}
      {!isMinimalPage && <Footer />}
    </div>
  );
}
