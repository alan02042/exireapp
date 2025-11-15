// src/components/explore/PostEventButton.tsx
"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useClaims } from "@/lib/use-claims";
import type { Claims } from "@/lib/auth-claims";

/** What the resolver returns for the CTA. */
export type ResolvedCta = {
  /** Button text */
  label: "Post an event" | "Under review" | "Action required" | "Create event";

  /** Visual intent */
  variant?: "default" | "secondary" | "destructive" | "outline";

  /** Optional disabled state (e.g., cooldowns) */
  disabled?: boolean;

  /** For navigation actions */
  href?: string;

  /** Optional aria label override */
  ariaLabel?: string;

  /** Optional click handler (useful for opening modals/wizards) */
  onClick?: () => Promise<void> | void;
};

export function PostEventButton({ className }: { className?: string }) {
  const router = useRouter();
  const { claims, loading: claimsLoading, refreshClaims } = useClaims();
  const [cta, setCta] = useState<ResolvedCta | null>(null);
  const [resolving, setResolving] = useState<boolean>(true);

  // Resolve CTA using a dedicated resolver module (lazy loaded)
  useEffect(() => {
    let cancelled = false;

    async function run() {
      setResolving(true);
      try {
        const mod = await import("@/components/explore/resolveBusinessCta");
        const resolveBusinessCta = mod.resolveBusinessCta as (args: {
          claims: Partial<Claims> | null;
          refreshClaims: () => Promise<void>;
          router: ReturnType<typeof useRouter>;
        }) => Promise<ResolvedCta>;

        const next = await resolveBusinessCta({ claims, refreshClaims, router });
        if (!cancelled) setCta(next);
      } catch (e) {
        // Fallback: default to "Post an event" that routes to /events/new (legacy)
        if (!cancelled) {
          setCta({
            label: "Post an event",
            variant: "default",
            onClick: () => router.push("/events/new"),
          });
        }
      } finally {
        if (!cancelled) setResolving(false);
      }
    }

    if (!claimsLoading) run();
    return () => {
      cancelled = true;
    };
  }, [claimsLoading, claims, refreshClaims, router]);

  const isBusy = claimsLoading || resolving;
  const label = useMemo(() => {
    if (isBusy) return "Loading…";
    return cta?.label ?? "Post an event";
  }, [isBusy, cta?.label]);

  const variant = cta?.variant ?? "default";
  const disabled = isBusy || !!cta?.disabled;

  const handleClick = async () => {
    if (disabled) return;
    if (cta?.onClick) {
      await cta.onClick();
      return;
    }
    if (cta?.href) {
      router.push(cta.href);
      return;
    }
    // Fallback legacy behavior
    router.push("/events/new");
  };

  return (
    <Button
      className={cn("rounded-[12px]", className)}
      variant={variant}
      disabled={disabled}
      onClick={handleClick}
      aria-label={cta?.ariaLabel ?? label}
    >
      {label}
    </Button>
  );
}
