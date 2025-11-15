// src/components/ui/SeparatorLine.tsx
import { cn } from "@/lib/utils";

export function SeparatorLine({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "py-3",           // vertical padding (adds space above & below)
        "w-full",
        "flex items-center",
        className
      )}
    >
      <div className="h-[2px] w-full bg-border/70" />
    </div>
  );
}
