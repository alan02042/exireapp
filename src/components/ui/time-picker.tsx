//src/components/
"use client";

import * as React from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Clock } from "lucide-react";

type Period = "AM" | "PM";

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

function to24h(val?: string | null) {
  if (!val) return undefined;
  const s = val.trim();

  // already in 24h "HH:mm"
  const m24 = s.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (m24) return `${m24[1].padStart(2, "0")}:${m24[2]}`;

  // "H:MM am/pm"
  const m12 = s.match(/^(\d{1,2}):([0-5]\d)\s*([ap]m)$/i);
  if (!m12) return undefined;

  const [, hh, mm, ap] = m12;
  let h = parseInt(hh, 10) % 12;      // <- changed to let
  if (ap.toLowerCase() === "pm") h += 12;

  return `${String(h).padStart(2, "0")}:${mm}`;
}

function from24h(val?: string | null):
  | { hour: number; minute: number; period: Period }
  | undefined {
  if (!val) return undefined;
  const m = val.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!m) return undefined;
  const h24 = parseInt(m[1], 10);
  const minute = parseInt(m[2], 10);
  const period: Period = h24 >= 12 ? "PM" : "AM";
  const hour = h24 % 12 || 12;
  return { hour, minute, period };
}

export interface TimePickerProps {
  value?: string;                     // accepts "HH:mm" or "H:MM AM/PM"
  onChange?: (value?: string) => void; // emits "HH:mm" or undefined
  disabled?: boolean;
  placeholder?: string;
  minuteStep?: 1 | 5 | 10 | 15 | 30;
  className?: string;
}

export function TimePicker({
  value,
  onChange,
  disabled,
  placeholder = "Pick a time",
  minuteStep = 5,
  className,
}: TimePickerProps) {
  const [open, setOpen] = React.useState(false);

  // normalize incoming value
  const normalized24 = React.useMemo(() => to24h(value), [value]);
  const initial = React.useMemo(() => from24h(normalized24 ?? undefined), [normalized24]);

  const [hour, setHour] = React.useState<number>(initial?.hour ?? 7);
  const [minute, setMinute] = React.useState<number>(initial?.minute ?? 0);
  const [period, setPeriod] = React.useState<Period>(initial?.period ?? "AM");

  React.useEffect(() => {
    if (!initial) return;
    setHour(initial.hour);
    setMinute(initial.minute);
    setPeriod(initial.period);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial?.hour, initial?.minute, initial?.period]);

  const emit = React.useCallback(
    (h: number, m: number, p: Period) => {
      const h24 = (h % 12) + (p === "PM" ? 12 : 0);
      onChange?.(`${String(h24).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
    },
    [onChange]
  );

  const setHourSafe = (n: number) => {
    const h = clamp(n || 12, 1, 12);
    setHour(h);
    emit(h, minute, period);
  };

  const setMinuteSafe = (n: number) => {
    const rounded = Math.round(n / minuteStep) * minuteStep;
    const m = clamp(rounded, 0, 59);
    setMinute(m);
    emit(hour, m, period);
  };

  const bump = (field: "hour" | "minute", dir: 1 | -1) => {
    if (field === "hour") {
      const next = (((hour - 1 + dir) % 12) + 12) % 12 + 1;
      setHourSafe(next);
    } else {
      const next = minute + dir * minuteStep;
      if (next < 0) setMinuteSafe(60 + next);
      else if (next >= 60) setMinuteSafe(next - 60);
      else setMinuteSafe(next);
    }
  };

  const label = React.useMemo(() => {
    if (!normalized24) return undefined;
    const f = from24h(normalized24);
    return f ? `${f.hour}:${String(f.minute).padStart(2, "0")} ${f.period}` : undefined;
  }, [normalized24]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          className={cn("w-full justify-start", !label && "text-muted-foreground", className)}
        >
          {label ?? placeholder}
          <Clock className="ml-auto size-4 opacity-60" />
        </Button>
      </PopoverTrigger>

      <PopoverContent className="w-64" align="start">
        <div className="space-y-3">
          <div className="text-sm font-medium">Enter time</div>

          {/* grid: hour spinner | colon | minute spinner | AM/PM */}
          <div className="grid grid-cols-[auto_auto_auto_auto] items-center gap-x-2">
            {/* Hour spinner (▲ input ▼ stacked) */}
            <div className="flex flex-col items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                className="size-5 p-0 text-xs"
                onClick={() => bump("hour", 1)}
                aria-label="Hour up"
              >
                ▲
              </Button>

              <Input
                inputMode="numeric"
                pattern="[0-9]*"
                className="h-8 w-12 px-0 text-center text-sm"
                value={String(hour)}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setHourSafe(parseInt(e.target.value.replace(/\D/g, "") || "0", 10))
                }
                onBlur={() => setHourSafe(hour)}
              />

              <Button
                type="button"
                variant="ghost"
                className="size-5 p-0 text-xs"
                onClick={() => bump("hour", -1)}
                aria-label="Hour down"
              >
                ▼
              </Button>
            </div>

            {/* colon */}
            <div className="text-lg select-none text-center">:</div>

            {/* Minute spinner (▲ input ▼ stacked) */}
            <div className="flex flex-col items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                className="size-5 p-0 text-xs"
                onClick={() => bump("minute", 1)}
                aria-label="Minute up"
              >
                ▲
              </Button>

              <Input
                inputMode="numeric"
                pattern="[0-9]*"
                className="h-8 w-12 px-0 text-center text-sm"
                value={String(minute).padStart(2, "0")}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setMinuteSafe(parseInt(e.target.value.replace(/\D/g, "") || "0", 10))
                }
                onBlur={() => setMinuteSafe(minute)}
              />

              <Button
                type="button"
                variant="ghost"
                className="size-5 p-0 text-xs"
                onClick={() => bump("minute", -1)}
                aria-label="Minute down"
              >
                ▼
              </Button>
            </div>

            {/* AM/PM */}
            <div className="row-span-3 self-center">
              <div className="flex">
                <Button
                  type="button"
                  variant={period === "AM" ? "default" : "outline"}
                  className="rounded-r-none h-8 px-2 text-sm"
                  onClick={() => {
                    setPeriod("AM");
                    emit(hour, minute, "AM");
                  }}
                >
                  AM
                </Button>
                <Button
                  type="button"
                  variant={period === "PM" ? "default" : "outline"}
                  className="rounded-l-none h-8 px-2 text-sm"
                  onClick={() => {
                    setPeriod("PM");
                    emit(hour, minute, "PM");
                  }}
                >
                  PM
                </Button>
              </div>
            </div>
          </div>

          {/* Footer: OK + Clear (No "Now" button) */}
          <div className="flex items-center justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              OK
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                onChange?.(undefined);
                setOpen(false);
              }}
            >
              Clear
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
