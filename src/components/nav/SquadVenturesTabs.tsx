// src/components/SquadVenturesTabs.tsx
'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import clsx from 'clsx';
import { motion, useReducedMotion } from 'framer-motion';
import GroupComposerBar from '@/features/groups/components/GroupComposerBar';
import { prefetchSafe } from '@/lib/prefetch-safe';

export default function SquadVenturesTabs() {
  const pathname = usePathname();
  const isSquads = pathname?.startsWith('/squads') ?? false;
  const isVentures = pathname?.startsWith('/ventures') ?? false;

  // Only show on these sections (mobile only)
  if (!isSquads && !isVentures) return null;

  return (
    <>
      <nav
        aria-label="Squads & Ventures navigation"
        className="
          sm:hidden sticky top-16 z-40
          bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60
          border-b
        "
      >
        <div className="container mx-auto max-w-7xl px-4">
          <div className="grid grid-cols-2">
            <TabLink href="/squads" active={isSquads} label="Squads" />
            <TabLink href="/ventures" active={isVentures} label="Ventures" />
          </div>
        </div>
      </nav>

      {/* Quick create bar below the tabs */}
      <div className="sm:hidden bg-background">
        <div className="container mx-auto max-w-7xl px-4 pt-3 pb-3">
          <GroupComposerBar defaultMode={isSquads ? 'squad' : 'venture'} />
        </div>
      </div>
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
      {active && (
        <motion.span
          layoutId="squad-ventures-underline"
          className="absolute bottom-0 left-0 right-0 h-[2px] bg-primary"
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : { type: 'spring', stiffness: 500, damping: 40 }
          }
        />
      )}
    </Link>
  );
}
