// src/components/profile/MessageButton.tsx
'use client';

import { Button } from '@/components/ui/button';
import { useTransition } from 'react';
import { openDirectMessageThread } from '@/lib/user-actions';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { MessageCircleHeart } from 'lucide-react';

export function MessageButton({
  userId,
  onMessage,
}: {
  userId: string;
  onMessage?: () => void;
}) {
  const { currentUser } = useAuth();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  if (!currentUser?.id || currentUser.id === userId) return null;

  return (
    <Button
      variant="secondary"
      size="sm" // optional: compact style from your size variants
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          if (onMessage) return onMessage();

          try {
            const { url } = await openDirectMessageThread(userId);
            router.push(url);
          } catch (err) {
            console.error('Failed to open message thread:', err);
            router.push('/messages'); // fallback
          }
        })
      }
    >
      <MessageCircleHeart className="h-4 w-4 mr-0.5" />
      Message
    </Button>
  );
}
