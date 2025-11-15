// src/components/search/SearchLauncher.tsx
"use client";

import { useEffect, useState } from "react";
import clsx from "clsx";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Search as SearchIcon } from "lucide-react";
import GlobalSearch from "@/components/search/GlobalSearch";

const ICON_SIZE =22;            // bigger icon
const STROKE_INACTIVE = 1.8;
const STROKE_ACTIVE = 1.8;

export default function SearchLauncher() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      document
        .querySelector<HTMLInputElement>('input[type="search"], input[role="searchbox"]')
        ?.focus();
    }, 10);
    return () => clearTimeout(t);
  }, [open]);

  // ⌘K / Ctrl+K opens
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const colorClass = open ? "text-primary" : "text-black dark:text-white";

  const Trigger = (
    <button
      type="button"
      aria-label="Open search"
      aria-expanded={open}
      className={clsx(
        'relative h-8 w-8 rounded-full flex items-center justify-center',
        'transition-colors transition-transform',
        colorClass,
        open && "scale-[1.06]"
      )}
    >
      <SearchIcon size={ICON_SIZE} strokeWidth={open ? STROKE_ACTIVE : STROKE_INACTIVE} />
      <span className="sr-only">Search</span>
    </button>
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{Trigger}</PopoverTrigger>
        <PopoverContent
        side="bottom"
        align="end"
        sideOffset={10}
        alignOffset={-16}
        collisionPadding={16}
        className="w-[92vw] max-w-[560px] p-3 rounded-2xl shadow-xl"
      >
        <GlobalSearch
          headerRight={
            <button
              className="text-sm text-primary px-2 py-2"
              onClick={() => setOpen(false)}
            >
              Cancel
            </button>
          }
          headerRightClassName="basis-[20%] text-right"  // 80/20; use 30% for 70/30
        />
      </PopoverContent>
    </Popover>
  );
}
