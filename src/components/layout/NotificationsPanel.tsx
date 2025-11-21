// src/components/layout/NotificationsPanel.tsx
'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { formatDistanceToNow } from 'date-fns';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';
import { UserAvatar } from '@/components/ui/UserAvatar';
import type { AppNotification } from '@/types/notification';
import {
  markNotificationAsRead,
  markAllNotificationsAsRead,
  markNotificationAsReadByRefPath, // NEW: path-agnostic updater
} from '@/services/notification-realtime';
import { useMemo, useState } from 'react';
import { prefetchSafe } from '@/lib/prefetch-safe';

/** Robustly coerce common Firestore/JSON date shapes to Date */
/** Robustly coerce common Firestore/JSON date shapes to Date */
function toJSDate(v: unknown): Date | null {
  if (!v) return null;

  // Handle object-like values (Firestore Timestamp, serialized timestamps, etc.)
  if (typeof v === 'object' && v !== null) {
    const anyVal = v as any;

    // Firestore Timestamp (.toDate)
    if (typeof anyVal.toDate === 'function') {
      try {
        return anyVal.toDate();
      } catch {
        // fall through to other shapes
      }
    }

    // Firestore serialized {_seconds, _nanoseconds}
    if (typeof anyVal._seconds === 'number') {
      const ms =
        anyVal._seconds * 1000 +
        Math.floor((anyVal._nanoseconds ?? 0) / 1e6);
      return new Date(ms);
    }

    // Firestore-like {seconds, nanoseconds}
    if (typeof anyVal.seconds === 'number') {
      const ms =
        anyVal.seconds * 1000 +
        Math.floor((anyVal.nanoseconds ?? 0) / 1e6);
      return new Date(ms);
    }
  }

  // Plain Date
  if (v instanceof Date) return v;

  // String or number timestamp
  if (typeof v === 'string' || typeof v === 'number') {
    const d = new Date(v);
    return isNaN(d.getTime()) ? null : d;
  }

  return null;
}


interface NotificationsPanelProps {
  notifications: AppNotification[]; // may include n.refPath from listener
  setNotifications: React.Dispatch<React.SetStateAction<AppNotification[]>>;
  currentUserId: string;
  onItemClick?: () => void;
}

/** Consider read if either `isRead` is true OR `readAt` exists */
function isRowRead(n: AppNotification) {
  const explicit =
    typeof n.isRead === 'boolean'
      ? n.isRead
      : typeof (n as any).read === 'boolean' // ← legacy boolean support
      ? (n as any).read
      : undefined;

  const hasReadAt = !!toJSDate((n as any).readAt);
  return hasReadAt || !!explicit;
}

export function NotificationsPanel({
  notifications,
  setNotifications,
  currentUserId,
  onItemClick,
}: NotificationsPanelProps) {
  const router = useRouter();
  const [markingAll, setMarkingAll] = useState(false);

  const unreadExists = useMemo(() => notifications.some((n) => !isRowRead(n)), [notifications]);

  const handleMarkAllAsRead = async () => {
    if (!unreadExists || markingAll) return;
    setMarkingAll(true);
    // optimistic UI: set both isRead + pseudo readAt for immediate UX
    const now = new Date();
    setNotifications((prev) =>
      prev.map((n) => (isRowRead(n) ? n : { ...n, isRead: true, readAt: now as any }))
    );
    try {
      await markAllNotificationsAsRead(currentUserId);
    } catch (e) {
      console.error('[notifications] markAllNotificationsAsRead failed', e);
    } finally {
      setMarkingAll(false);
    }
  };

  const handleMarkAsRead = async (id?: string) => {
    if (!id) return;
    const row = notifications.find((n) => n.id === id);
    if (!row || isRowRead(row)) return; // skip redundant writes

    // optimistic UI: set both isRead + pseudo readAt for immediate UX
    const now = new Date();
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true, readAt: now as any } : n))
    );
    try {
      const refPath = (row as any).refPath as string | undefined; // may be provided by listener
      if (refPath) {
        await markNotificationAsReadByRefPath(refPath); // path-agnostic (works for legacy + canonical)
      } else {
        await markNotificationAsRead(currentUserId, id); // fallback to canonical path
      }
    } catch (e) {
      console.error('[notifications] markNotificationAsRead failed', e, { id, row });
    }
  };

  return (
    <Card className="border-0 shadow-none">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-lg font-headline">Notifications</CardTitle>
        <Button
          variant="link"
          size="sm"
          onClick={handleMarkAllAsRead}
          disabled={!unreadExists || markingAll}
          aria-disabled={!unreadExists || markingAll}
          className={cn((!unreadExists || markingAll) && 'pointer-events-none opacity-60')}
        >
          Mark all as read
        </Button>
      </CardHeader>

      <CardContent className="p-0">
        <ScrollArea className="h-96">
          {notifications.length === 0 ? (
            <p className="py-16 text-center text-muted-foreground">No notifications yet.</p>
          ) : (
            <ul className="divide-y" aria-live="polite">
              {notifications.map((n) => {
                const created = toJSDate((n as any).createdAt);
                const unread = !isRowRead(n);

                // Canonical deep link per rules: `link`; fallbacks for legacy shapes
                const href =
                  (n as any).link ??
                  (n as any).targetUrl ??
                  (n as any).url ??
                  ((n as any).postId ? `/posts/${(n as any).postId}` : undefined);

                // Prefer canonical 'fromUser' (server-denormalized), fallback to 'actor*' legacy
                const fromUser = (n as any).fromUser as
                  | { name?: string | null; avatarUrl?: string | null; photoURL?: string | null }
                  | undefined;
                const actorObj = (n as any).actor as
                  | { name?: string | null; avatarUrl?: string | null; photoURL?: string | null }
                  | undefined;

                const displayName =
                  fromUser?.name ??
                  actorObj?.name ??
                  (n as any).actorName ??
                  'Someone';

                const avatarUrl =
                  fromUser?.avatarUrl ??
                  actorObj?.avatarUrl ??
                  (n as any).actorAvatarUrl ??
                  undefined;

                const photoURL =
                  fromUser?.photoURL ??
                  actorObj?.photoURL ??
                  avatarUrl ??
                  undefined;

                // Title/body fallbacks: many server docs use "message" instead of title/body
                const title = (n as any).title ?? (n as any).message ?? 'Notification';
                const body = (n as any).body ?? undefined;

                const content = (
                  <div className="flex items-start space-x-3">
                    <div className={cn('shrink-0 rounded-full', unread && 'ring-2 ring-primary/50')}>
                      <UserAvatar user={{ name: displayName, avatarUrl, photoURL }} size="sm" />
                    </div>

                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium">{title}</p>
                      {body ? (
                        <p className="mt-0.5 text-sm text-muted-foreground line-clamp-2 break-words">
                          {body}
                        </p>
                      ) : null}
                      <p className="mt-1 text-xs text-muted-foreground">
                        {created ? formatDistanceToNow(created, { addSuffix: true }) : 'just now'}
                      </p>
                    </div>
                  </div>
                );

                const commonItemProps = {
                  className: cn('p-4 transition-colors', 'hover:bg-muted/50', unread && 'bg-primary/5'),
                  'data-state': unread ? 'unread' : 'read',
                } as const;

                return (
                  <li key={n.id} className="p-0">
                    {href ? (
                      <Link
                        href={href}
                        className={cn('block', commonItemProps.className)}
                        prefetch={false}
                        onMouseEnter={() => prefetchSafe(router, href, 200)}
                        onFocus={() => prefetchSafe(router, href, 200)}
                        onClick={() => {
                          if (unread) handleMarkAsRead(n.id);
                          onItemClick?.();
                        }}
                      >
                        {content}
                      </Link>
                    ) : (
                      <div
                        {...commonItemProps}
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          if (unread) handleMarkAsRead(n.id);
                          onItemClick?.();
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            if (unread) handleMarkAsRead(n.id);
                            onItemClick?.();
                          }
                        }}
                        aria-pressed={!unread}
                        aria-label={unread ? 'Mark notification as read' : 'Notification'}
                      >
                        {content}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </ScrollArea>
      </CardContent>
    </Card>
  );
}
