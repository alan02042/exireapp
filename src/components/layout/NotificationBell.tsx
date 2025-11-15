// src/components/layout/NotificationBell.tsx
'use client';

import { useState, useEffect, useId, useRef } from 'react';
import { Bell } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useAuth } from '@/lib/auth';
import type { AppNotification } from '@/types/notification';
import { NotificationsPanel } from '@/components/layout/NotificationsPanel';
import { listenNotifications } from '@/services/notification-realtime';
import { cn } from '@/lib/utils';
import { usePathname } from 'next/navigation';
import { Timestamp } from 'firebase/firestore';

const ICON_SIZE = 22;
const STROKE = 1.8;

function isInvalidId(id: string | null | undefined) {
  return !id || id === 'guest' || id === 'undefined' || id === 'null';
}

/** Normalize read status to align with rules (isRead/readAt) and keep TS happy. */
function normalizeNotifications(rows: AppNotification[]): AppNotification[] {
  return rows.map((r) => {
    const hasReadAt = (r as any).readAt instanceof Timestamp;
    const readViaBoolean =
      typeof r.isRead === 'boolean'
        ? r.isRead
        : typeof (r as any).read === 'boolean'
        ? (r as any).read
        : undefined;

    const isRead = hasReadAt ? true : !!readViaBoolean;
    return { ...r, isRead };
  });
}

function projectForEquality(n: AppNotification) {
  const createdAtMs = (n as any).createdAt?.toMillis?.() ?? null;
  const readAtMs = (n as any).readAt?.toMillis?.() ?? null;
  return { id: n.id, isRead: !!n.isRead, createdAtMs, readAtMs };
}

export function NotificationBell() {
  const { authReady, userId } = useAuth();
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const contentId = useId();
  const lastJsonRef = useRef<string>('');

  // Close popover on route change
  useEffect(() => setOpen(false), [pathname]);

  // Subscribe when auth is ready and we have a real uid
  useEffect(() => {

    if (!authReady || !userId || isInvalidId(userId)) {
      lastJsonRef.current = '';
      setNotifications([]);
      setUnreadCount(0);
      return;
    }

    const stop = listenNotifications(userId, {
      limit: 50,
      onData: (rows) => {
        const normalized = normalizeNotifications(rows);
        const nextJson = JSON.stringify(normalized.map(projectForEquality));
        if (nextJson === lastJsonRef.current) return;
        lastJsonRef.current = nextJson;

        setNotifications(normalized);
        setUnreadCount(normalized.reduce((n, r) => n + (r.isRead ? 0 : 1), 0));
      },
      onError: (err, debug) => {
        console.error('[notifications] onSnapshot error:', err, debug);
        lastJsonRef.current = '';
        setNotifications([]);
        setUnreadCount(0);
      },
    });

    return () => stop?.();
  }, [authReady, userId]);

  // Don’t render until we know auth state & have a usable uid
  if (!authReady || !userId || isInvalidId(userId)) return null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={unreadCount ? `Notifications (${unreadCount} new)` : 'Notifications'}
          aria-expanded={open}
          aria-controls={contentId}
          className={cn(
            'relative h-8 w-8 rounded-full flex items-center justify-center transition-colors',
            open ? 'text-primary' : 'text-black dark:text-white'
          )}
        >
          <Bell size={ICON_SIZE} strokeWidth={STROKE} />
          {unreadCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full rounded-full opacity-75 animate-ping bg-primary" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-primary ring-2 ring-background" />
            </span>
          )}
        </button>
      </PopoverTrigger>

      <PopoverContent id={contentId} align="end" side="bottom" sideOffset={8} alignOffset={-4} className="w-80 p-0">
        <NotificationsPanel
          notifications={notifications}
          setNotifications={setNotifications}
          currentUserId={userId}
          onItemClick={() => setOpen(false)}
        />
      </PopoverContent>
    </Popover>
  );
}
