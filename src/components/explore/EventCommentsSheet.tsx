// src/components/explore/EventCommentsSheet.tsx
'use client';

import * as React from 'react';
import Image from 'next/image';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Separator } from '@/components/ui/separator';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';
import { useAuth } from '@/lib/auth';
import {
  createEventComment,
  listEventComments,
} from '@/services/event-engagement';
import type { CommentDoc } from '@/types/comment';
import {
  MessageSquare,
  CornerDownRight,
  Send,
  Heart,
  Loader2,
  MoreHorizontal,
} from 'lucide-react';
import { ActionIcon } from '@/components/ui/ActionIcon';

// Small helper to like/unlike a comment (event comments)
async function toggleCommentLike(eventId: string, commentId: string) {
  const { getAuth } = await import('firebase/auth');
  const auth = getAuth();
  const u = auth.currentUser;
  if (!u) throw new Error('Not signed in');
  const token = await u.getIdToken(false);

  const res = await fetch(
    `/api/events/${encodeURIComponent(eventId)}/comments/${encodeURIComponent(
      commentId
    )}/like`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      credentials: 'same-origin',
      cache: 'no-store',
    }
  );
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json?.success === false) {
    throw new Error(json?.message || 'Failed to toggle like');
  }
  return json.data as { liked: boolean; viewerHasLiked: boolean; likesCount: number };
}

type Props = {
  eventId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Optional: pass an event title for the header */
  title?: string;
};

export function EventCommentsSheet({ eventId, open, onOpenChange, title }: Props) {
  const { currentUser } = useAuth();
  const [posting, setPosting] = useState(false);
  const [text, setText] = useState('');
  const [topLevel, setTopLevel] = useState<CommentDoc[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canPost = !!currentUser && text.trim().length > 0;

  const loadTop = useCallback(
    async (cursor?: string) => {
      setLoading(true);
      setError(null);
      try {
        const res = await listEventComments(eventId, {
          parentId: null,
          limit: 50,
          cursor,
        });
        if (!res.success) throw new Error(res.message);
        if (cursor) {
          setTopLevel((prev) => [...prev, ...res.data.comments]);
        } else {
          setTopLevel(res.data.comments);
        }
        setNextCursor(res.data.nextCursor);
      } catch (e: any) {
        setError(e?.message || 'Failed to load comments');
      } finally {
        setLoading(false);
      }
    },
    [eventId]
  );

  // Load on open
  useEffect(() => {
    if (open) void loadTop(undefined);
  }, [open, loadTop]);

  const postComment = useCallback(async () => {
    if (!canPost) return;
    setPosting(true);
    try {
      const res = await createEventComment(eventId, { text: text.trim(), parentId: null });
      if (!res.success) throw new Error(res.message);

      // Optimistic prepend
      const now = new Date();
      const optimistic: CommentDoc = {
        id: res.data.id,
        postId: eventId, // reused field name in CommentDoc
        authorId: currentUser!.id,
        author: {
          uid: currentUser!.id,
          name: currentUser!.name || 'You',
          handle: (currentUser!.handle || '').replace(/^@+/, ''),
          avatarUrl: currentUser!.avatarUrl ?? currentUser!.photoURL ?? null,
          photoURL: currentUser!.photoURL ?? null,
        },
        text: text.trim(),
        parentId: null,
        replyToUserId: null,
        rootId: null,
        depth: 0,
        timestamp: now,
        createdAt: now,
        likesCount: 0,
        repliesCount: 0,
        replyCount: 0,
        deleted: false,
        viewerHasLiked: false,
      };
      setTopLevel((prev) => [optimistic, ...prev]);
      setText('');
    } catch (e: any) {
      // eslint-disable-next-line no-alert
      alert(e?.message || 'Failed to comment');
    } finally {
      setPosting(false);
    }
  }, [canPost, currentUser, eventId, text]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-lg p-0 flex flex-col">
        <div className="px-5 pt-5 pb-2">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2">
              <MessageSquare className="h-5 w-5 text-primary" />
              Comments{title ? ` · ${title}` : ''}
            </SheetTitle>
            <SheetDescription>
              Join the conversation. Be kind and keep it relevant.
            </SheetDescription>
          </SheetHeader>
        </div>
        <Separator />

        {/* Composer */}
        <div className="px-5 py-4">
          <div className="flex gap-3">
            <div className="relative h-9 w-9 rounded-[15px] overflow-hidden bg-muted shrink-0">
              {currentUser?.avatarUrl || currentUser?.photoURL ? (
                <Image
                  src={currentUser.avatarUrl || currentUser.photoURL || ''}
                  alt={currentUser?.name || 'You'}
                  fill
                  style={{ objectFit: 'cover' }}
                />
              ) : (
                <div className="h-full w-full grid place-content-center text-xs text-muted-foreground">
                  🙂
                </div>
              )}
            </div>
            <div className="flex-1">
              <Textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={currentUser ? 'Write a comment…' : 'Sign in to comment'}
                className="min-h-[72px] resize-none"
                disabled={!currentUser || posting}
              />
              <div className="mt-2 flex items-center justify-end gap-2">
                <Button
                  size="sm"
                  onClick={postComment}
                  disabled={!canPost || posting}
                >
                  {posting ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Posting…
                    </>
                  ) : (
                    <>
                      <Send className="mr-2 h-4 w-4" />
                      Post
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>
        </div>
        <Separator />

        {/* Comments list */}
        <div className="flex-1 min-h-0">
          <ScrollArea className="h-full">
            <div className="px-5 py-4 space-y-4">
              {error && (
                <p className="text-sm text-destructive">{error}</p>
              )}
              {loading && topLevel.length === 0 && (
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading comments…
                </div>
              )}
              {topLevel.length === 0 && !loading && !error && (
                <p className="text-sm text-muted-foreground">
                  No comments yet — be the first!
                </p>
              )}

              {topLevel.map((c) => (
                <CommentItem
                  key={c.id}
                  eventId={eventId}
                  comment={c}
                />
              ))}

              {/* Load more (cursor) */}
              {nextCursor && (
                <div className="pt-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => loadTop(nextCursor)}
                    disabled={loading}
                  >
                    {loading ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Loading…
                      </>
                    ) : (
                      'Load more'
                    )}
                  </Button>
                </div>
              )}
            </div>
          </ScrollArea>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/* -------------------------------------------------------
   Single comment (with inline like + reply view)
   ------------------------------------------------------- */

function CommentItem({
  eventId,
  comment,
}: {
  eventId: string;
  comment: CommentDoc;
}) {
  const { currentUser } = useAuth();
  const [liked, setLiked] = useState<boolean>(!!comment.viewerHasLiked);
  const [count, setCount] = useState<number>(comment.likesCount || 0);
  const [replyOpen, setReplyOpen] = useState(false);
  const [replies, setReplies] = useState<CommentDoc[] | null>(null);
  const [replyCursor, setReplyCursor] = useState<string | undefined>(undefined);
  const [loadingReplies, setLoadingReplies] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [postingReply, setPostingReply] = useState(false);

  const authorName = comment.author?.name || 'Anonymous';
  const authorHandle = comment.author?.handle ? `@${comment.author.handle}` : '';
  const avatar = comment.author?.avatarUrl || comment.author?.photoURL || '';

  const loadReplies = useCallback(
    async (cursor?: string) => {
      if (loadingReplies) return;
      setLoadingReplies(true);
      try {
        const res = await listEventComments(eventId, {
          parentId: comment.id,
          limit: 50,
          cursor,
        });
        if (!res.success) throw new Error(res.message);
        if (cursor) {
          setReplies((prev) => ([...(prev || []), ...res.data.comments]));
        } else {
          setReplies(res.data.comments);
        }
        setReplyCursor(res.data.nextCursor);
      } catch {
        // ignore for now; could surface toast
      } finally {
        setLoadingReplies(false);
      }
    },
    [comment.id, eventId, loadingReplies]
  );

  const onToggleLike = useCallback(async () => {
    try {
      const r = await toggleCommentLike(eventId, comment.id);
      setLiked(r.viewerHasLiked);
      setCount(r.likesCount);
    } catch {
      // eslint-disable-next-line no-alert
      alert('Failed to like comment');
    }
  }, [comment.id, eventId]);

  const onReply = useCallback(async () => {
    if (!currentUser || !replyText.trim()) return;
    setPostingReply(true);
    try {
      const res = await createEventComment(eventId, {
        text: replyText.trim(),
        parentId: comment.id,
        replyToUserId: comment.authorId || null,
      });
      if (!res.success) throw new Error(res.message);

      // Ensure replies are visible
      if (!replyOpen) setReplyOpen(true);
      if (replies === null) {
        await loadReplies(undefined);
      } else {
        const now = new Date();
        const optimistic: CommentDoc = {
          id: res.data.id,
          postId: eventId,
          authorId: currentUser.id,
          author: {
            uid: currentUser.id,
            name: currentUser.name || 'You',
            handle: (currentUser.handle || '').replace(/^@+/, ''),
            avatarUrl: currentUser.avatarUrl ?? currentUser.photoURL ?? null,
            photoURL: currentUser.photoURL ?? null,
          },
          text: replyText.trim(),
          parentId: comment.id,
          replyToUserId: comment.authorId || null,
          rootId: comment.rootId ?? comment.id,
          depth: ((comment.depth || 0) + 1) as 1 | 2,
          timestamp: now,
          createdAt: now,
          likesCount: 0,
          repliesCount: 0,
          replyCount: 0,
          deleted: false,
          viewerHasLiked: false,
        };
        setReplies((prev) => ([...(prev || []), optimistic]));
      }
      setReplyText('');
    } catch (e: any) {
      // eslint-disable-next-line no-alert
      alert(e?.message || 'Failed to reply');
    } finally {
      setPostingReply(false);
    }
  }, [comment, currentUser, eventId, loadReplies, replyOpen, replyText, replies]);

  return (
    <div className="flex gap-3">
      <div className="relative h-9 w-9 rounded-[15px] overflow-hidden bg-muted shrink-0">
        {avatar ? (
          <Image
            src={avatar}
            alt={authorName}
            fill
            style={{ objectFit: 'cover' }}
          />
        ) : (
          <div className="h-full w-full grid place-content-center text-xs text-muted-foreground">
            🙂
          </div>
        )}
      </div>

      <div className="flex-1 min-w-0">
        <div className="rounded-md bg-muted/40 p-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-medium truncate">{authorName}</div>
              {authorHandle && (
                <div className="text-xs text-muted-foreground truncate">
                  {authorHandle}
                </div>
              )}
            </div>
            <button
              className="text-muted-foreground hover:text-foreground transition-colors"
              aria-label="More"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </div>
          <p className="mt-2 text-sm whitespace-pre-wrap break-words">
            {comment.text}
          </p>
        </div>

        <div className="mt-1.5 flex items-center gap-2 text-xs text-muted-foreground">
          <ActionIcon
            aria-label="Like comment"
            active={liked}
            onClick={onToggleLike}
          >
            <Heart className="h-3.5 w-3.5" />
            {count > 0 ? String(count) : 'Like'}
          </ActionIcon>

          <ActionIcon
            aria-label="Reply to comment"
            onClick={() => {
              const willOpen = !replyOpen;
              setReplyOpen(willOpen);
              if (willOpen && replies === null) void loadReplies();
            }}
          >
            <CornerDownRight className="h-3.5 w-3.5" />
            Reply
            {typeof comment.repliesCount === 'number' && comment.repliesCount > 0
              ? ` (${comment.repliesCount})`
              : ''}
          </ActionIcon>
        </div>

        {/* Replies */}
        {replyOpen && (
          <div className="mt-2 ml-5 space-y-3">
            {replies?.map((r) => (
              <CommentItem key={r.id} eventId={eventId} comment={r} />
            ))}
            {replyCursor && (
              <div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => loadReplies(replyCursor)}
                  disabled={loadingReplies}
                >
                  {loadingReplies ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Loading…
                    </>
                  ) : (
                    'Load more replies'
                  )}
                </Button>
              </div>
            )}

            {/* Reply composer */}
            <div className="flex gap-2 pt-1">
              <Textarea
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="Write a reply…"
                className="min-h-[56px] resize-none"
                disabled={!currentUser || postingReply}
              />
              <Button
                onClick={onReply}
                disabled={!currentUser || !replyText.trim() || postingReply}
                className="self-start"
                size="xs"
              >
                {postingReply ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
