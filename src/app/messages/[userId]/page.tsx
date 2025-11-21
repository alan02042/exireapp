// src/app/messages/[userId]/page.tsx
'use client';

import { useParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import {
  getMessagesBetweenUsers,
  sendDirectMessage,
  createDirectMessageChat,
} from '@/services/chat-service';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ArrowRight, Loader2 } from 'lucide-react';

interface Message {
  id: string;
  senderId: string;
  receiverId: string;
  content: string;
  timestamp: string; // ISO
}

function toIso(ts: any): string {
  try {
    if (ts?.toDate && typeof ts.toDate === 'function') return ts.toDate().toISOString();
    if (ts instanceof Date) return ts.toISOString();
    if (typeof ts === 'number') return new Date(ts).toISOString();
    if (typeof ts === 'string') return new Date(ts).toISOString();
  } catch {}
  return new Date().toISOString();
}

export default function ChatThreadPage() {
  const { userId: otherIdParam } = useParams() as { userId: string };
  const { currentUser } = useAuth();

  // ✅ UID first, legacy id fallback
  const meId = currentUser?.uid ?? (currentUser as any)?.id ?? null;
  const otherId = typeof otherIdParam === 'string' ? otherIdParam : null;

  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [newMessage, setNewMessage] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  // Auto-scroll when messages change
  useEffect(() => {
    scrollRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Initial fetch
  useEffect(() => {
    let cancelled = false;

    async function run() {
      if (!meId || !otherId) return;

      setLoading(true);
      try {
        const raw = await getMessagesBetweenUsers(meId, otherId);
        if (cancelled) return;

        const transformed: Message[] = (raw ?? []).map((msg: any) => ({
          id: String(msg.id),
          senderId: String(msg.senderId ?? msg.fromId ?? ''),
          receiverId: String((msg.senderId ?? msg.fromId) === meId ? otherId : meId),
          content: String(msg.text ?? msg.content ?? ''),
          timestamp: toIso(msg.createdAt ?? msg.timestamp),
        }));

        setMessages(transformed);
      } catch (e) {
        console.error('getMessagesBetweenUsers failed:', e);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    run();
    return () => {
      cancelled = true;
    };
  }, [meId, otherId]);

  async function handleSendMessage() {
    if (!meId || !otherId) return;
    const text = newMessage.trim();
    if (!text) return;

    setSending(true);
    try {
      // ✅ ensure DM thread exists / get chatId
      const chatId = await createDirectMessageChat(meId, otherId);
      // ✅ send via chatId
      await sendDirectMessage(chatId, meId, text);

      setNewMessage('');

      // Refresh the thread view
      const raw = await getMessagesBetweenUsers(meId, otherId);
      const transformed: Message[] = (raw ?? []).map((msg: any) => ({
        id: String(msg.id),
        senderId: String(msg.senderId ?? msg.fromId ?? ''),
        receiverId: String((msg.senderId ?? msg.fromId) === meId ? otherId : meId),
        content: String(msg.text ?? msg.content ?? ''),
        timestamp: toIso(msg.createdAt ?? msg.timestamp),
      }));
      setMessages(transformed);
    } catch (e) {
      console.error('sendDirectMessage failed:', e);
    } finally {
      setSending(false);
    }
  }
/* eslint-disable tailwindcss/classnames-order */
  return (
    <div className="py-8">
      <Card className="mx-auto w-full max-w-2xl rounded-xl shadow-lg">
        <CardHeader>
          <CardTitle className="font-headline text-xl">Chat</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col max-h-[60vh] space-y-4 overflow-y-auto">
          {loading ? (
            <div className="space-y-3">
              {[...Array(5)].map((_, i) => (
                <Skeleton key={i} className="h-8 w-full" />
              ))}
            </div>
          ) : messages.length > 0 ? (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`max-w-[80%] rounded-lg px-4 py-2 ${
                  msg.senderId === meId
                    ? 'self-end bg-primary text-white'
                    : 'self-start bg-muted text-foreground'
                }`}
                title={new Date(msg.timestamp).toLocaleString()}
              >
                {msg.content}
              </div>
            ))
          ) : (
            <p className="italic text-muted-foreground">No messages yet.</p>
          )}
          <div ref={scrollRef} />
        </CardContent>
      </Card>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!sending) void handleSendMessage();
        }}
        className="mx-auto mt-4 flex w-full max-w-2xl gap-2"
      >
        <Input
          placeholder="Type a message..."
          value={newMessage}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
            setNewMessage(e.target.value)
          }
          disabled={sending || !meId || !otherId}
        />
        <Button
          type="submit"
          disabled={sending || !newMessage.trim() || !meId || !otherId}
        >
          {sending ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <ArrowRight className="size-4" />
          )}
        </Button>
      </form>
    </div>
  );
}
