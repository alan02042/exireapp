// src/components/business/BusinessFollowSlot.tsx
"use client";

import { useAuth } from "@/lib/auth";
import * as React from "react";
import { FollowBusinessButton } from "./FollowBusinessButton";
import { cn } from "@/lib/utils";

type Props = {
  businessUid?: string | null;
  /** If you can tell this is a business profile; otherwise leave undefined and still render. */
  isBusiness?: boolean;
  /** Hide when current viewer *is* the business (optional, default true) */
  hideIfSelf?: boolean;
  className?: string;
};

export function BusinessFollowSlot({
  businessUid,
  isBusiness = true,
  hideIfSelf = true,
  className,
}: Props) {
  const { currentUser } = useAuth(); // adjust if currentUser or user

  if (!businessUid) return null;
  if (!isBusiness) return null;
  if (hideIfSelf && currentUser?.uid === businessUid) return null;

  return (
    <div className={cn("ml-auto", className)}>
      <FollowBusinessButton businessUid={businessUid} />
    </div>
  );
}
