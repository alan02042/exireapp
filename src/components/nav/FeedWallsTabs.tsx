// src/components/nav/FeedWallsTab.tsx
'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import clsx from 'clsx';
import { motion, useReducedMotion } from 'framer-motion';
import PostComposerBar from '@/components/feed/PostComposerBar';
import { Info } from 'lucide-react';
import { prefetchSafe } from '@/lib/prefetch-safe';

type Props = {
  /** Optional: pass from the feed page (desktop renders its own legend) */
  currentUserCountry?: string;
};

export default function FeedWallsTabs({ currentUserCountry }: Props) {
  const pathname = usePathname();

  const isWalls = pathname?.startsWith('/walls');
  const isFeed = pathname?.startsWith('/feed'); // root "/" redirects; keep strict
  const isExplore = pathname?.startsWith('/explore');

  // Only show on feed/walls/explore routes (mobile only)
  const showTabs = !!(isFeed || isWalls || isExplore);
  if (!showTabs) return null;

  return (
    <>
      {/* Sticky mobile tabs (stay right under the Header) */}
      <nav
        aria-label="Feed / Walls / Explore navigation"
        className="
          sm:hidden sticky top-16 z-40
          bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60
          border-b
        "
      >
        <div className="container mx-auto max-w-7xl px-4">
          <div className="grid grid-cols-3">
            <TabLink href="/feed" active={!!isFeed} label="Feed" />
            <TabLink href="/walls" active={!!isWalls} label="Walls" />
            <TabLink href="/explore" active={!!isExplore} label="Explore" />
          </div>
        </div>
      </nav>

      {/* Composer sits BELOW the tabs (mobile only) */}
      {isFeed && (
        <div className="sm:hidden bg-background">
          <div className="container mx-auto max-w-7xl px-4 pt-3 pb-3">
            <PostComposerBar />

            {/* Mobile-only country legend under composer */}
            {currentUserCountry ? (
              <div className="mt-2">
                <div className="sm:hidden flex items-center justify-center text-xs text-muted-foreground px-3 py-2">
                  <Info className="w-3 h-3 mr-1.5 text-primary shrink-0" />
                  <span>Showing posts from {currentUserCountry}.</span>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </>
  );
}

function TabLink({
  href,
  active,
  label,
}: {
  href: string;
  active: boolean;
  label: string;
}) {
  const router = useRouter();
  const prefersReducedMotion = useReducedMotion();

  return (
    <Link
      href={href}
      prefetch={false}
      onMouseEnter={() => prefetchSafe(router, href, 150)}
      onFocus={() => prefetchSafe(router, href, 150)}
      aria-current={active ? 'page' : undefined}
      className={clsx(
        'relative flex h-11 items-center justify-center text-sm font-medium',
        active ? 'text-foreground' : 'text-muted-foreground'
      )}
    >
      {label}
      {active ? (
        <motion.span
          layoutId="feed-walls-underline"
          className="absolute bottom-0 left-0 right-0 h-[2px] bg-primary"
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : { type: 'spring', stiffness: 500, damping: 40 }
          }
        />
      ) : null}
    </Link>
  );
}
