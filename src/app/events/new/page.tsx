// src/app/events/new/page.tsx
"use client";

import { useEffect, Suspense } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useClaims } from "@/lib/use-claims";

/**
 * Events creation is gated behind verification/capabilities.
 * If the account is not allowed, redirect back to Explore
 * and signal the page (via query) to open the business wizard/modal.
 */

// Lazy-load the composer to keep this route snappy.
// NOTE: EventComposer.tsx exports default — no named export.
const EventComposer = dynamic(() => import("@/components/events/EventComposer"), {
  ssr: false,
  loading: () => (
    <div className="flex items-center justify-center h-40 text-muted-foreground">
      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
      Loading composer…
    </div>
  ),
});

export default function NewEventPage() {
  const router = useRouter();
  const {
    loading,
    canPostEvents,       // capability flag (admins / privileged business)
    isBusinessVerified,  // hard gate for verified business accounts
  } = useClaims();

  // Allowed if verified OR explicitly granted capability to post events.
  const isAllowed = !loading && (isBusinessVerified || canPostEvents === true);

  useEffect(() => {
    if (loading) return;

    if (!isAllowed) {
      // Prevent bouncing back here repeatedly in the same session.
      const onceKey = "exire:new-event-redirected";
      const alreadyRedirected = sessionStorage.getItem(onceKey) === "1";
      if (!alreadyRedirected) {
        sessionStorage.setItem(onceKey, "1");
        // Hint Explore to open the appropriate CTA / wizard.
        router.replace("/explore?cta=post&reason=needs_verification");
      } else {
        router.replace("/explore");
      }
    }
  }, [loading, isAllowed, router]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 text-muted-foreground">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        Checking your posting privileges…
      </div>
    );
  }

  if (!isAllowed) {
    // We’ve kicked off a redirect — render a minimal state while it happens.
    return (
      <div className="flex items-center justify-center h-64 text-muted-foreground">
        Redirecting to Explore…
      </div>
    );
  }

  // Verified or capability-allowed → compose away.
  return (
    <div className="px-4 py-6">
      <Suspense
        fallback={
          <div className="flex items-center justify-center h-40 text-muted-foreground">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Loading composer…
          </div>
        }
      >
        <EventComposer />
      </Suspense>
    </div>
  );
}
