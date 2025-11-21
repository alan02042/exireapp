// src/app/messages/page.tsx
'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { MessageSquare, Plus, Search } from 'lucide-react';

import { useAuth } from '@/lib/auth';
import { getDirectChatsForUser } from '@/services/chat-service';

import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { UserAvatar } from '@/components/ui/UserAvatar';

/* ------------------------------------------------------------------ *
 * Small utils (robust timestamp → Date, time display like iOS/IG)
 * ------------------------------------------------------------------ */
function toJSDate(v: unknown): Date | null {
  // Firestore Timestamp (.toDate)
  // @ts-expect-error duck-typing
  if (v && typeof v === 'object' && typeof v.toDate === 'function') return v.toDate();
  if (typeof v === 'string' || typeof v === 'number') {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function formatWhen(d: Date | null): string {
  if (!d) return '';
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();

  if (sameDay) {
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  // If within 7 days, show weekday; else show short date
  const diff = Math.abs(+now - +d) / (1000 * 60 * 60 * 24);
  if (diff < 7) return d.toLocaleDateString([], { weekday: 'short' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

type TabKey = 'all' | 'unread' | 'requests';

export default function MessagesPage() {
  const { currentUser, loading } = useAuth();
  const userId = (currentUser as any)?.id ?? (currentUser as any)?.uid ?? null;

  const router = useRouter();

  const [isLoading, setIsLoading] = useState(true);
  const [conversations, setConversations] = useState<any[]>([]);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState<TabKey>('all');

  useEffect(() => {
    let cancelled = false;

    async function run() {
      if (loading) return;

      if (!userId) {
        // Not signed in → go to login
        router.replace('/auth/login');
        return;
      }

      try {
        const chats = await getDirectChatsForUser(userId);
        if (!cancelled) {
          const list = Array.isArray(chats) ? chats : [];
          setConversations(list);
          setIsLoading(false);
        }
      } catch (e) {
        console.error('getDirectChatsForUser failed:', e);
        if (!cancelled) setIsLoading(false);
      }
    }

    run();
    return () => {
      cancelled = true;
    };
  }, [userId, loading, router]);

  /* ------------------------------------------------------------------ *
   * Derived: filter + sort like modern apps
   * ------------------------------------------------------------------ */
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();

    let rows = (conversations || []).map((c) => {
      const partner = c?.chatPartner ?? {};
      const partnerId = partner.id ?? partner.uid;
      const last = c?.lastMessage ?? {};
      const ts = toJSDate(last?.timestamp) ?? null;

      // Best-effort unread detection
      const unread =
        Number(c?.unreadCount) > 0 ||
        (last?.isRead === false && last?.senderId !== userId);

      return {
        id: c?.chatId ?? `${partnerId}-${ts?.getTime() ?? Math.random()}`,
        partnerId,
        name: partner?.name ?? 'Unknown user',
        avatarUrl: partner?.avatarUrl ?? partner?.photoURL ?? undefined,
        lastText:
          typeof last?.content === 'string' ? last.content : 'No messages yet',
        lastAt: ts,
        unread,
        raw: c,
      };
    });

    // Sort by last activity desc
    rows.sort((a, b) => (b.lastAt?.getTime() ?? 0) - (a.lastAt?.getTime() ?? 0));

    // Filter by tab
    if (active === 'unread') rows = rows.filter((r) => r.unread);
    if (active === 'requests') {
      // If you support message requests, replace this condition.
      rows = rows.filter((r) => r.raw?.isRequest === true);
    }

    // Search
    if (q) {
      rows = rows.filter(
        (r) =>
          r.name.toLowerCase().includes(q) ||
          (r.lastText ?? '').toLowerCase().includes(q),
      );
    }

    return rows;
  }, [conversations, query, active, userId]);

  const unreadCount = useMemo(
    () => filtered.filter((r) => r.unread).length,
    [filtered],
  );

  /* ------------------------------------------------------------------ *
   * Render
   * ------------------------------------------------------------------ */
  return (
    <div className="container mx-auto max-w-3xl px-4 pt-6 pb-24">
      {/* Sticky header */}
      <div className="sticky top-16 z-40 bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="flex items-center justify-between py-3">
          <h1 className="flex items-center gap-2 text-2xl font-headline font-bold">
            <MessageSquare className="size-6" />
            Chats
          </h1>
          <Link href="/messages/new" aria-label="Start a new message">
            <Button size="xs" className="rounded-2xl">
              <Plus className="size-5" />
            </Button>
          </Link>
        </div>

        {/* Search */}
        <div className="relative pb-3">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 opacity-60" />
          <Input
            value={query}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
              setQuery(e.target.value)
            }
            placeholder="Search messages"
            className="rounded-xl pl-9"
          />
        </div>

        {/* Tabs (pill filters) */}
        <div className="flex gap-2 pb-3">
          {(
            [
              { key: 'all', label: 'All' },
              { key: 'unread', label: 'Unread' },
              { key: 'requests', label: 'Requests' },
            ] as { key: TabKey; label: string }[]
          ).map((t) => (
            <button
              key={t.key}
              onClick={() => setActive(t.key)}
              className={cn(
                'rounded-full border px-3 py-1.5 text-sm transition',
                active === t.key
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-transparent bg-muted/50 hover:bg-muted',
              )}
            >
              <span className="align-middle">{t.label}</span>
              {t.key === 'unread' && unreadCount > 0 && (
                <Badge
                  variant="secondary"
                  className="ml-2 h-5 rounded-full px-1.5"
                >
                  {unreadCount}
                </Badge>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* List */}
      <Card className="border-none shadow-none">
        {isLoading ? (
          <div className="space-y-3 pt-4">
            {Array.from({ length: 7 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3">
                <Skeleton className="size-12 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-2/5" />
                  <Skeleton className="h-4 w-3/5" />
                </div>
                <Skeleton className="h-4 w-10" />
              </div>
            ))}
          </div>
        ) : filtered.length ? (
          <ScrollArea className="h-[calc(100vh-220px)]">
            <ul className="divide-y">
              {filtered.map((row) => (
                <li key={row.id}>
                  <Link
                    href={`/messages/${row.partnerId}`}
                    className="flex items-center gap-3 p-3 transition hover:bg-muted/60 focus-visible:bg-muted/60"
                  >
                    <UserAvatar
                      user={{
                        name: row.name,
                        avatarUrl: row.avatarUrl,
                        photoURL: row.avatarUrl,
                      }}
                      className="size-12 rounded-2xl"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-semibold">
                          {row.name}
                        </span>
                        {row.unread && (
                          <span className="inline-block size-2 rounded-full bg-primary ml-1" />
                        )}
                      </div>
                      <p className="line-clamp-1 text-sm text-muted-foreground">
                        {row.lastText}
                      </p>
                    </div>
                    <div className="pl-2 text-xs text-muted-foreground tabular-nums">
                      {formatWhen(row.lastAt)}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </ScrollArea>
        ) : (
          <EmptyState onStart={() => router.push('/messages/new')} />
        )}
      </Card>

      {/* Floating Action Button (mobile-first) */}
      <Link
        href="/messages/new"
        className="fixed bottom-20 right-5 inline-flex size-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg hover:opacity-95 focus-visible:ring-2 md:bottom-8 md:right-8"
        aria-label="Compose new message"
      >
        <Plus className="size-5" />
      </Link>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Empty State
 * ------------------------------------------------------------------ */
function EmptyState({ onStart }: { onStart: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 py-16 text-center">
      <div className="rounded-2xl bg-muted p-5">
        <MessageSquare className="size-8 opacity-70" />
      </div>
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">No conversations yet</h2>
        <p className="text-sm text-muted-foreground">
          Start a new chat to connect with people.
        </p>
      </div>
      <Button onClick={onStart} className="rounded-2xl">
        <Plus className="mr-2 size-4" />
        New message
      </Button>
    </div>
  );
}
