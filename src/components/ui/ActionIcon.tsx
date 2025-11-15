// src/components/ui/ActionIcon.tsx
"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

type Props = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  /** Optional active state if you want to tint the label/icon (e.g., when liked) */
  active?: boolean;
  /** Size: default = sm */
  size?: "sm" | "md";
};

export const ActionIcon = React.forwardRef<HTMLButtonElement, Props>(
  ({ className, active = false, size = "sm", type = "button", children, ...props }, ref) => {
    const sizeClasses = size === "md" ? "px-3 py-2 text-sm" : "px-2 py-1 text-sm";
    return (
      <button
        ref={ref}
        type={type}
        aria-pressed={active || undefined}
        className={cn(
          "inline-flex items-center gap-1 rounded-md select-none",
          "focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
          "hover:bg-transparent active:bg-transparent", // no micro-interactions
          "disabled:opacity-50 disabled:pointer-events-none",
          active ? "text-primary" : "text-foreground/90",
          sizeClasses,
          className
        )}
        {...props}
      >
        {children}
      </button>
    );
  }
);
ActionIcon.displayName = "ActionIcon";
