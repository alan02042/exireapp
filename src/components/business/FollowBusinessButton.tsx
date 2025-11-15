// src/components/business/FollowBusinessButton.tsx
"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { useOptimisticUpdate } from "@/hooks/use-optimistic-update";

type Props = {
  businessUid: string; // matches your usage; server route is [businessId]
  className?: string;
};

export function FollowBusinessButton({ businessUid, className }: Props) {
  const { currentUser, updateCurrentUser } = useAuth();
  const { optimisticUpdate } = useOptimisticUpdate();
  const [busy, setBusy] = React.useState(false);

  const following: string[] = React.useMemo(
    () => currentUser?.followingBusinessIds ?? [],
    [currentUser]
  );
  const isFollowing = following.includes(businessUid);

  const handleToggle = async () => {
    if (!currentUser) {
      // optionally: route to login here
      return;
    }

    const applyOptimistic = () => {
      const next = isFollowing
        ? following.filter((id) => id !== businessUid)
        : [...following, businessUid];
      updateCurrentUser({ followingBusinessIds: next });
    };

    const serverAction = async () => {
      // Attach Firebase ID token for server auth
      let headers: HeadersInit = { "Cache-Control": "no-store" };
      try {
        const { getAuth } = await import("firebase/auth");
        const tok = await getAuth().currentUser?.getIdToken();
        if (tok) headers = { ...headers, Authorization: `Bearer ${tok}` };
      } catch {
        /* non-fatal; if you use session cookies on the server, this may still succeed */
      }

      const res = await fetch(`/api/businesses/${businessUid}/follow`, {
        method: isFollowing ? "DELETE" : "POST",
        headers,
        cache: "no-store",
      });
      if (!res.ok) {
        const msg = await res.text().catch(() => "");
        throw new Error(msg || "Follow toggle failed");
      }
    };

    const rollbackOptimistic = () => {
      updateCurrentUser({ followingBusinessIds: following });
    };

    setBusy(true);
    try {
      await optimisticUpdate(applyOptimistic, serverAction, rollbackOptimistic, {
        successMessage: isFollowing ? "Unfollowed" : "Now following",
        errorMessage: "Follow toggle failed",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button
      type="button"
      size="sm"
      onClick={handleToggle}
      disabled={busy || !currentUser}
      aria-pressed={isFollowing}
      variant={isFollowing ? "secondary" : "default"}
      className={cn(
        "rounded-[12px] focus-visible:ring-2 focus-visible:ring-blue-500",
        className
      )}
    >
      {isFollowing ? "Following" : "Follow"}
    </Button>
  );
}
