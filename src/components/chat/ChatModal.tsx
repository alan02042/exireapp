// src/components/chat/ChatModal.tsx
'use client';

import { useState, useEffect, useRef, useTransition } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogClose,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Send, Loader2, X } from 'lucide-react';
import { createDirectMessageChat, sendDirectMessage, getMessages } from '@/services/chat-service';
import type { UserProfile } from '@/types/user'; // UserProfile with `id`
import { formatDistanceToNow } from 'date-fns';
import type { ChatMessage } from '@/types/chat';

function toDateSafe(v: any): Date {
  if (!v) return new Date();
  if (v instanceof Date) return v;
  if (typeof v?.toDate === 'function') return v.toDate(); // Firestore Timestamp
  if (typeof v?.seconds === 'number') return new Date(v.seconds * 1000); // Timestamp-like
  if (typeof v === 'string' || typeof v === 'number') {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return new Date();
}

interface ChatModalProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  chatPartner: UserProfile; // expects `id`
  currentUser: UserProfile; // expects `id`
}

export function ChatModal({ isOpen, onOpenChange, chatPartner, currentUser }: ChatModalProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [newMessageText, setNewMessageText] = useState('');
  const [chatId, setChatId] = useState<string | null>(null);
  const [isFetching, startFetching] = useTransition();
  const [isSending, startSending] = useTransition();
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const viewerId = (currentUser as any)?.uid ?? currentUser?.id;
  const partnerId = (chatPartner as any)?.uid ?? chatPartner?.id;

  useEffect(() => {
    if (!isOpen || !viewerId || !partnerId) return;

    startFetching(async () => {
      const id = await createDirectMessageChat(viewerId, partnerId); // ✅ use canonical ids
      setChatId(id);
      const fetchedMessages = await getMessages(id);
      setMessages(fetchedMessages);
    });
  }, [isOpen, viewerId, partnerId]);

  useEffect(() => {
    if (scrollAreaRef.current) {
      const scrollViewport = scrollAreaRef.current.querySelector(
        'div[data-radix-scroll-area-viewport]'
      );
      if (scrollViewport) {
        scrollViewport.scrollTop = scrollViewport.scrollHeight;
      }
    }
  }, [messages]);

  const handleSendMessage = () => {
    if (!newMessageText.trim() || !chatId) return;
    const senderId = viewerId; // canonical
    if (!senderId) return;

    startSending(async () => {
      await sendDirectMessage(chatId, senderId, newMessageText); // ✅ pass string
      setNewMessageText('');
      const newMessages = await getMessages(chatId);
      setMessages(newMessages);
    });
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col p-0 sm:max-w-lg md:max-w-xl lg:max-w-2xl">
        <DialogHeader className="flex flex-row items-center space-x-3 border-b p-4">
          <UserAvatar user={chatPartner} size="md" />
          <DialogTitle>{chatPartner.name}</DialogTitle>
          <DialogClose asChild className="ml-auto">
            <Button type="button" variant="ghost" size="xs">
              <X className="size-4" />
            </Button>
          </DialogClose>
        </DialogHeader>

        <ScrollArea className="grow" ref={scrollAreaRef}>
          <div className="space-y-4 p-4">
            {isFetching ? (
              <div className="flex h-full items-center justify-center">
                <Loader2 className="size-8 animate-spin" />
              </div>
            ) : (
              messages.map((msg) => {
                const isMine = viewerId && msg.senderId === viewerId;
                const createdAt = toDateSafe(msg.createdAt);

                return (
                  <div
                    key={msg.id}
                    className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[75%] rounded-lg p-3 ${
                        isMine ? 'bg-primary text-primary-foreground' : 'bg-muted'
                      }`}
                    >
                      <p className="text-sm">{msg.text}</p>
                      <p
                        className={`mt-1 text-xs ${
                          isMine
                            ? 'text-primary-foreground/70'
                            : 'text-muted-foreground'
                        }`}
                      >
                        {formatDistanceToNow(createdAt, { addSuffix: true })}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </ScrollArea>

        <DialogFooter className="border-t p-4">
          <div className="flex w-full items-center space-x-2">
            <Textarea
              value={newMessageText}
              onChange={(e) => setNewMessageText(e.target.value)}
              placeholder="Type a message..."
              className="resize-none flex-1"
              rows={1}
              disabled={isSending}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSendMessage();
                }
              }}
            />
            <Button
              type="button"
              onClick={handleSendMessage}
              disabled={isSending || !newMessageText.trim()}
            >
              {isSending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Send className="size-4" />
              )}
              <span className="sr-only">Send</span>
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
