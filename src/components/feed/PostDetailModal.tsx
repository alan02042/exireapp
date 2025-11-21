// src/components/feed/PostDetailModal.tsx
'use client';

import React from 'react';
import type { Post } from '@/types/post';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import type { CommentDoc as CommentType } from '@/types/comment';
import { fetchCommentsForPost, createComment } from '@/services/comment-service';
import { Loader2, MessageSquareWarning, Send } from 'lucide-react';
import { ErrorBoundary } from 'react-error-boundary';
import { Comment } from './Comment';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import type { FireTimestamp, MinimalAuthor } from '@/types/post';
import { FollowBusinessButton } from '@/components/business/FollowBusinessButton';
import Image from 'next/image';

interface PostDetailModalProps {
  post: Post;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** Called after a NEW top-level comment is successfully created */
  onCommentAdded?: () => void;
}

function CommentsErrorFallback({ error }: { error: Error }) {
  return (
    <div role="alert" className="p-4 text-center text-destructive bg-destructive/10 rounded-md">
      <MessageSquareWarning className="mx-auto size-8 mb-2" />
      <p className="font-semibold">Could not load comments</p>
      <p className="text-sm">{error.message}</p>
    </div>
  );
}

// Throw inside the ErrorBoundary subtree
function Rethrow({ error }: { error: Error }): JSX.Element {
  throw error;
}

/* ---------- small inline post renderer (avoids circular import with PostViewer) ---------- */

const safeString = (v?: string | null) => (typeof v === 'string' ? v : '');
const normalizeHandle = (h?: string | null) => safeString(h).replace(/^@+/, '').trim();

function toDate(v: unknown): Date | null {
  const anyV = v as any;

  // Firestore Timestamp (.toDate)
  if (anyV && typeof anyV === 'object' && typeof anyV.toDate === 'function') {
    return anyV.toDate();
  }

  // {_seconds,_nanoseconds}
  if (anyV && typeof anyV === 'object' && typeof anyV._seconds === 'number') {
    const ms =
      anyV._seconds * 1000 + Math.floor((anyV._nanoseconds ?? 0) / 1e6);
    return new Date(ms);
  }

  // {seconds,nanoseconds}
  if (anyV && typeof anyV === 'object' && typeof anyV.seconds === 'number') {
    const ms =
      anyV.seconds * 1000 + Math.floor((anyV.nanoseconds ?? 0) / 1e6);
    return new Date(ms);
  }

  if (v instanceof Date) return v;

  if (typeof v === 'string' || typeof v === 'number') {
    const d = new Date(v);
    return isNaN(d.getTime()) ? null : d;
  }

  return null;
}

function toFireTimestamp(d: Date): FireTimestamp {
  const ms = d.getTime();
  return { seconds: Math.floor(ms / 1000), nanoseconds: (ms % 1000) * 1_000_000 };
}

function relative(d: Date | null) {
  if (!d) return 'just now';
  return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(
    -Math.round((Date.now() - d.getTime()) / 60000),
    'minute'
  );
}

function InlinePost({
  post,
  rightSlot,
}: {
  post: Post;
  /** Optional right-side header slot (e.g., Follow button) */
  rightSlot?: React.ReactNode;
}) {
  const createdAt = toDate((post as any).createdAt);

  // Prefer canonical author; ensure strings (not null/undefined) and no leading "@"
  const name = safeString(post.author?.name) || 'Anonymous';
  // handle not shown here, but normalize anyway in case you render it later
  const _handle = normalizeHandle(post.author?.handle);

  const avatarUrl =
    post.author?.avatarUrl ??
    post.author?.photoURL ??
    (post as any).authorAvatarUrl ??
    null;

  return (
    <Card className="overflow-hidden">
      <CardContent className="p-4 sm:p-6">
        {/* Header */}
        <div className="flex items-center gap-3 mb-3">
          <UserAvatar user={{ name, avatarUrl, photoURL: avatarUrl }} />
          <div className="min-w-0 flex-1">
            <div className="font-medium leading-tight truncate">{name}</div>
            <div className="text-xs text-muted-foreground">{relative(createdAt)}</div>
          </div>
          {rightSlot ? <div className="ml-2">{rightSlot}</div> : null}
        </div>

        {/* Text */}
        {post.content ? (
          <div className="text-sm leading-relaxed whitespace-pre-wrap break-words">
            {post.content}
          </div>
        ) : null}

        {/* Image */}
        {post.imageUrl ? (
          <div className="mt-3 rounded-lg overflow-hidden border">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <Image
              src={post.imageUrl}
              alt="Post media"
              className="w-full h-auto object-cover"
              loading="lazy"
            />
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

/* ----------------------------------------------------------------------------------------- */

export function PostDetailModal({
  post,
  isOpen,
  onOpenChange,
  onCommentAdded,
}: PostDetailModalProps) {
  const [comments, setComments] = React.useState<CommentType[]>([]);
  const [isLoadingComments, setIsLoadingComments] = React.useState(true);
  const [loadError, setLoadError] = React.useState<Error | null>(null);

  // simple composer and follow gate
  const { currentUser } = useAuth();
  const [text, setText] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const [isComposing, setIsComposing] = React.useState(false);

  // Figure out if the post author is a business and, if so, their uid
  const businessUid =
    (post.author as any)?.uid ??
    (post as any)?.authorId ??
    null;

  const isBusinessAuthor =
    ['business', 'business-admin'].includes((post.author as any)?.role) ||
    !!(post.author as any)?.businessVerified ||
    (post as any)?.authorType === 'business';

  const currentUserId = (currentUser as any)?.id ?? (currentUser as any)?.uid ?? null;
  const showFollow =
    isBusinessAuthor && businessUid && currentUserId && currentUserId !== businessUid;

  React.useEffect(() => {
    if (!isOpen) return;
    let ignore = false;

    setComments([]);
    setLoadError(null);
    setIsLoadingComments(true);

    (async () => {
      try {
        const data = await fetchCommentsForPost(post.id); // top-level (parentId = null)
        if (!ignore) setComments(data);
      } catch (error) {
        console.error('Failed to fetch comments:', error);
        if (!ignore) setLoadError(error instanceof Error ? error : new Error('Failed to load comments'));
      } finally {
        if (!ignore) setIsLoadingComments(false);
      }
    })();

    return () => {
      ignore = true;
    };
  }, [isOpen, post.id]);

  async function handleSend() {
    const value = text.trim();
    if (!value || !currentUser || pending) return;

    const uid = (currentUser as any).uid ?? (currentUser as any).id;
    if (!uid) return;

    // optimistic top-level comment
    const now = new Date();
    const optimisticAuthor: MinimalAuthor = {
      uid,
      name: safeString((currentUser as any).name) || 'You',
      handle: normalizeHandle((currentUser as any).handle),
      avatarUrl: (currentUser as any).avatarUrl ?? null,
      photoURL: (currentUser as any).photoURL ?? (currentUser as any).avatarUrl ?? null,
    };

    const optimistic: CommentType = {
      id: `opt-${Date.now()}`,
      postId: post.id,
      authorId: uid,
      author: optimisticAuthor,
      text: value,
      parentId: null,
      replyToUserId: null,
      timestamp: toFireTimestamp(now),
      createdAt: toFireTimestamp(now),
      likesCount: 0,
      repliesCount: 0,   // ✅ add missing field
      replyCount: 0,     // keep legacy mirror for UI that reads replyCount
      depth: 0,          // ✅ top-level comment
      rootId: null,      // optional but consistent with other components
      deleted: false,
    };

    setPending(true);
    setComments((c) => [...c, optimistic]); // keep ascending order
    setText('');

    try {
      const { id } = await createComment(post.id, { text: value });
      setComments((c) => c.map((it) => (it.id === optimistic.id ? { ...it, id } : it)));
      onCommentAdded?.();
    } catch (e) {
      console.error('[post-detail] create comment failed', e);
      // rollback
      setComments((c) => c.filter((x) => x.id !== optimistic.id));
      setText(value);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          'p-0 fixed inset-0 m-0 w-svw h-dvh max-w-none rounded-none',
          'grid grid-rows-[auto,1fr,auto]',
          'sm:inset-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2',
          'sm:rounded-2xl sm:border sm:shadow-lg sm:w-[min(95vw,960px)] sm:h-[min(90vh,820px)]'
        )}
      >
        {/* Single accessible name (screen-reader only) */}
        <DialogTitle className="sr-only">Post details</DialogTitle>

        {/* Body */}
        <div className="min-h-0 overflow-y-auto p-4 sm:px-6 space-y-6">
          {/* Render the post inline with optional follow button on the right */}
          <InlinePost
            post={post}
            rightSlot={
              showFollow ? (
                <FollowBusinessButton businessUid={String(businessUid)} />
              ) : null
            }
          />

          <section aria-labelledby="post-comments-heading">
            <h3 id="post-comments-heading" className="text-lg font-semibold mb-3">
              Comments
            </h3>

            <ErrorBoundary FallbackComponent={CommentsErrorFallback}>
              {loadError ? (
                <Rethrow error={loadError} />
              ) : isLoadingComments ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="size-6 animate-spin" />
                </div>
              ) : (
                <div className="space-y-4" role="list" aria-live="polite">
                  {comments.length > 0 ? (
                    comments.map((c) => <Comment key={c.id} comment={c} roleListItem />)
                  ) : (
                    <p className="text-muted-foreground">No comments yet.</p>
                  )}
                </div>
              )}
            </ErrorBoundary>
          </section>
        </div>

        {/* Composer */}
        <div className="border-t bg-background px-4 sm:px-6 py-3">
          {currentUser ? (
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!isComposing) handleSend();
              }}
            >
              <UserAvatar user={currentUser} />
              <Input
                value={text}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setText(e.target.value)}
                onCompositionStart={() => setIsComposing(true)}
                onCompositionEnd={() => setIsComposing(false)}
                placeholder="Add a comment…"
                className="flex-1"
                inputMode="text"
                disabled={pending}
              />
              <Button size="sm" type="submit" disabled={!text.trim() || pending}>
                {pending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                <span className="sr-only">Post comment</span>
              </Button>
            </form>
          ) : (
            <div className="text-sm text-muted-foreground text-center">
              Sign in to comment.
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
