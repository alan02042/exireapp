// src/components/feed/PostStandalone.tsx
'use client';

import * as React from 'react';
import { ChevronLeft, Loader2, Send, MessageCircle, Heart } from 'lucide-react';
import type { Post, MinimalAuthor, FireTimestamp } from '@/types/post';
import type { CommentDoc as CommentType } from '@/types/comment';
import { Comment } from '@/components/feed/Comment';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { useAuth } from '@/lib/auth';
import {
  createComment,
  fetchCommentsForPost,
  createReply,
  canReply,
} from '@/services/comment-service';
import { cn } from '@/lib/utils';
import { toggleLikeOnPost } from '@/services/post-client';
import { useToast } from '@/hooks/use-toast';
import { useRouter } from 'next/navigation';
import { ActionIcon } from '@/components/ui/ActionIcon';
import Image from 'next/image';

/* ----------------------------- helpers ---------------------------------- */

function toFireTimestamp(d: Date): FireTimestamp {
  const ms = d.getTime();
  return { seconds: Math.floor(ms / 1000), nanoseconds: (ms % 1000) * 1_000_000 };
}

function toDate(v: unknown): Date | null {
  // Firestore Timestamp (.toDate)
  if (
    v &&
    typeof v === 'object' &&
    'toDate' in v &&
    typeof (v as { toDate: () => Date }).toDate === 'function'
  ) {
    try {
      return (v as { toDate: () => Date }).toDate();
    } catch {
      // fall through
    }
  }

  // {_seconds,_nanoseconds} – serialized Firestore Timestamp
  if (v && typeof v === 'object' && '_seconds' in v && typeof (v as any)._seconds === 'number') {
    const ts = v as { _seconds: number; _nanoseconds?: number };
    const ms = ts._seconds * 1000 + Math.floor((ts._nanoseconds ?? 0) / 1e6);
    return new Date(ms);
  }

  // {seconds,nanoseconds} – alternative serialized shape
  if (v && typeof v === 'object' && 'seconds' in v && typeof (v as any).seconds === 'number') {
    const ts = v as { seconds: number; nanoseconds?: number };
    const ms = ts.seconds * 1000 + Math.floor((ts.nanoseconds ?? 0) / 1e6);
    return new Date(ms);
  }

  if (v instanceof Date) return v;

  if (typeof v === 'string' || typeof v === 'number') {
    const d = new Date(v);
    return isNaN(d.getTime()) ? null : d;
  }

  return null;
}

function relative(d: Date | null) {
  if (!d) return 'just now';
  return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(
    -Math.round((Date.now() - d.getTime()) / 60000),
    'minute'
  );
}

const safeString = (v?: string | null) => (typeof v === 'string' ? v : '');
const normalizeHandle = (h?: string | null) => safeString(h).replace(/^@+/, '').trim();

/* ------------------------------ UI bits --------------------------------- */

function InlinePost({ post }: { post: Post }) {
  const createdAt = toDate((post as any).createdAt);
  const author = {
    name: safeString(post.author?.name) || 'Anonymous',
    avatarUrl:
      post.author?.avatarUrl ??
      post.author?.photoURL ??
      // legacy field tolerance
      (post as any).authorAvatarUrl ??
      null,
    photoURL:
      post.author?.photoURL ??
      post.author?.avatarUrl ??
      (post as any).authorAvatarUrl ??
      null,
  };

  return (
    <Card className="overflow-hidden">
      <CardContent className="p-4 sm:p-6">
        {/* Header */}
        <div className="flex items-center gap-3 mb-3">
          <UserAvatar user={{ name: author.name, avatarUrl: author.avatarUrl, photoURL: author.photoURL }} />
          <div className="min-w-0">
            <div className="font-medium leading-tight truncate">{author.name}</div>
            <div className="text-xs text-muted-foreground">{relative(createdAt)}</div>
          </div>
        </div>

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

/* ---------------------------- main component ---------------------------- */

export default function PostStandalone({
  post,
  initialComments,
}: {
  post: Post;
  initialComments: CommentType[];
}) {
  const { currentUser } = useAuth();
  const { toast } = useToast();

  // comments
  const [comments, setComments] = React.useState<CommentType[]>(initialComments);
  const commentsCount = React.useMemo(() => comments.length, [comments]);

  // per-parent replies (works for both depth=0 and depth=1 parents)
  const [repliesByParent, setRepliesByParent] = React.useState<Record<string, CommentType[]>>({});
  const [loadingReplies, setLoadingReplies] = React.useState<Record<string, boolean>>({});
  const [openParents, setOpenParents] = React.useState<Record<string, boolean>>({});
  // the comment we’ll insert under (level-1 parent)
  const [replyTo, setReplyTo] = React.useState<CommentType | null>(null);
  // optional override: who we’re addressing (depth-2 author)
  const [replyToUserOverride, setReplyToUserOverride] = React.useState<string | null>(null);

  // likes
  const initialLikesCount = Math.max(
    0,
    (post as any).likesCount ?? (post as any).likeCount ?? (post as any).likes ?? 0
  );
  const initialViewerHasLiked = !!((post as any).viewerHasLiked ?? false);

  const [likeCount, setLikeCount] = React.useState<number>(initialLikesCount);
  const [liked, setLiked] = React.useState<boolean>(initialViewerHasLiked);
  const [likePending, setLikePending] = React.useState(false);

  React.useEffect(() => {
    if (typeof (post as any).viewerHasLiked === 'boolean') return;
    const uid = currentUser?.uid ?? (currentUser as any)?.id ?? '';
    const likedBy: string[] = Array.isArray((post as any).likedBy) ? (post as any).likedBy : [];
    setLiked(uid ? likedBy.includes(uid) : false);
  }, [currentUser, post]);

  async function handleToggleLike() {
    if (!currentUser || likePending) return;
    setLikePending(true);
    const prevLiked = liked;
    const prevCount = likeCount;
    const nextLiked = !prevLiked;
    const nextCount = Math.max(0, prevCount + (nextLiked ? 1 : -1));
    setLiked(nextLiked);
    setLikeCount(nextCount);
    try {
      const res = await toggleLikeOnPost(post.id);
      const viewerHasLiked = (res as any).viewerHasLiked ?? (res as any).liked ?? nextLiked;
      const likesCount = (res as any).likesCount ?? (res as any).likeCount ?? nextCount;
      setLiked(!!viewerHasLiked);
      setLikeCount(Math.max(0, Number(likesCount) || 0));
    } catch {
      setLiked(prevLiked);
      setLikeCount(prevCount);
    } finally {
      setLikePending(false);
    }
  }

  // composer
  const [text, setText] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const [isComposing, setIsComposing] = React.useState(false);

  async function handleSend() {
    const value = text.trim();
    if (!value || !currentUser || pending) return;

    const uid = currentUser.uid ?? (currentUser as any).id;
    if (!uid) return;

    // If replying, enforce depth/cap client-side (server also enforces)
    if (replyTo) {
      const gate = canReply(replyTo);
      if (!gate.allowed) {
        toast({ title: gate.reason ?? 'Reply not allowed.' });
        return;
      }
    }

    const optimisticAuthor: MinimalAuthor = {
      uid,
      name: safeString((currentUser as any).name) || 'You',
      handle: normalizeHandle((currentUser as any).handle),
      avatarUrl: (currentUser as any).avatarUrl ?? null,
      photoURL: (currentUser as any).photoURL ?? (currentUser as any).avatarUrl ?? null,
    };

    const now = new Date();

    if (replyTo) {
      // posting a reply (works for depth 0 and depth 1 parents)
      setPending(true);
      try {
        await createReply(
          post.id,
          replyTo.id,
          value,
          // if we’re replying to a depth-2 person, address them; else default to the parent’s author
          replyToUserOverride ?? replyTo.authorId ?? null,
          replyTo
        );

        // bump parent counters locally (wherever the parent might be shown)
        setComments((list) =>
          list.map((c) =>
            c.id === replyTo.id
              ? {
                  ...c,
                  repliesCount:
                    Math.max(0, (c as any).repliesCount ?? (c as any).replyCount ?? 0) + 1,
                  replyCount:
                    Math.max(0, (c as any).replyCount ?? (c as any).repliesCount ?? 0) + 1,
                }
              : c
          )
        );
        setRepliesByParent((m) => {
          const updated: Record<string, CommentType[]> = {};
          for (const key of Object.keys(m)) {
            updated[key] = m[key].map((c) =>
              c.id === replyTo.id
                ? {
                    ...c,
                    repliesCount:
                      Math.max(0, (c as any).repliesCount ?? (c as any).replyCount ?? 0) + 1,
                    replyCount:
                      Math.max(0, (c as any).replyCount ?? (c as any).repliesCount ?? 0) + 1,
                  }
                : c
            );
          }
          return { ...m, ...updated };
        });

        // show the thread we just replied to & refresh it
        setOpenParents((m) => ({ ...m, [replyTo.id]: true }));
        const rows = await fetchCommentsForPost(post.id, replyTo.id);
        setRepliesByParent((m) => ({ ...m, [replyTo.id]: rows }));

        setReplyTo(null);
        setReplyToUserOverride(null);
        setText('');
      } catch (e) {
        console.error('[reply] failed', e);
        toast({ variant: 'destructive', title: 'Failed to post reply' });
      } finally {
        setPending(false);
      }
      return;
    }

    // posting a top-level comment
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
      repliesCount: 0,
      replyCount: 0, // legacy mirror
      deleted: false,
      depth: 0 as const,
      rootId: null,
    };

    setComments((c) => [optimistic, ...c]);
    setText('');
    setPending(true);

    try {
      const { id } = await createComment(post.id, { text: value });
      setComments((c) => c.map((item) => (item.id === optimistic.id ? { ...item, id } : item)));
    } catch {
      setComments((c) => c.filter((x) => x.id !== optimistic.id));
      setText(value);
    } finally {
      setPending(false);
    }
  }

  async function loadReplies(parentId: string) {
    if (repliesByParent[parentId] || loadingReplies[parentId]) return;
    setLoadingReplies((m) => ({ ...m, [parentId]: true }));
    try {
      const rows = await fetchCommentsForPost(post.id, parentId);
      setRepliesByParent((m) => ({ ...m, [parentId]: rows }));
      // Update counts where the parent lives
      setComments((list) =>
        list.map((x) =>
          x.id === parentId ? { ...x, repliesCount: rows.length, replyCount: rows.length } : x
        )
      );
      setRepliesByParent((m) => {
        const copy = { ...m };
        for (const key of Object.keys(copy)) {
          copy[key] = copy[key].map((x) =>
            x.id === parentId ? { ...x, repliesCount: rows.length, replyCount: rows.length } : x
          );
        }
        return copy;
      });
    } finally {
      setLoadingReplies((m) => ({ ...m, [parentId]: false }));
    }
  }

  function toggleReplies(parent: CommentType) {
    const id = parent.id;
    const nextOpen = !openParents[id];
    setOpenParents((m) => ({ ...m, [id]: nextOpen }));
    if (nextOpen) void loadReplies(id);
  }

  const router = useRouter();
  const goBack = React.useCallback(() => {
    try {
      router.back();
    } catch {
      router.push('/feed');
    }
  }, [router]);

  return (
    <div className={cn('h-dvh overflow-hidden grid grid-rows-[auto,1fr,auto] bg-background')}>
      {/* Header */}
      <header className="sticky top-0 z-10 border-b bg-background">
        <div className="flex items-center gap-2 px-3 py-1">
          <button
            type="button"
            onClick={goBack}
            className="-ml-1 p-2 rounded-md hover:bg-muted"
            aria-label="Back"
            title="Back"
          >
            <ChevronLeft className="size-5" />
          </button>
          <h1 className="mx-auto sm:mx-0 text-base font-medium">Post</h1>
          <span className="w-5" aria-hidden />
        </div>
      </header>

      {/* Body */}
      <main className="min-h-0 overflow-y-auto p-4 sm:px-6 space-y-4">
        <InlinePost post={post} />

        <section aria-labelledby="comments-heading">
          {/* Like + counts */}
          <div className="flex items-center gap-3 mb-3">
            <ActionIcon
              aria-label={liked ? 'Unlike post' : 'Like post'}
              title={liked ? 'Unlike' : 'Like'}
              onClick={handleToggleLike}
              disabled={!currentUser || likePending}
              active={liked}
            >
              <Heart className="size-4" fill={liked ? 'currentColor' : 'none'} />
              <span className="text-sm font-normal">
                {likeCount === 1 ? 'Like' : 'Likes'}
              </span>
              <span className="ml-1 font-normal text-muted-foreground">{likeCount}</span>
            </ActionIcon>

            <div className="inline-flex items-center gap-1 text-sm text-muted-foreground">
              <MessageCircle className="size-4" aria-hidden />
              <span className="font-normal">
                {commentsCount === 1 ? 'Comment' : 'Comments'}
              </span>
              <span className="ml-1 font-normal">{commentsCount}</span>
            </div>
          </div>

          <div className="space-y-4" role="list" aria-live="polite">
            {comments.length ? (
              comments.map((c) => (
                <div key={c.id}>
                  <Comment
                    comment={c}
                    roleListItem
                    onReply={(cm) => {
                      // replying to a top-level item -> insert under it
                      setReplyTo(cm);
                      setReplyToUserOverride(null);
                      const el = document.getElementById(
                        'post-standalone-composer'
                      ) as HTMLInputElement | null;
                      el?.focus();
                    }}
                    onViewReplies={() => toggleReplies(c)}
                    repliesOpen={!!openParents[c.id]}
                    replyCountOverride={(repliesByParent[c.id] ?? null)?.length}
                  />

                  {/* Depth 1 replies */}
                  {openParents[c.id] && (
                    <div className="mt-2 ml-2 space-y-3" role="list">
                      {loadingReplies[c.id] && !repliesByParent[c.id] ? (
                        <p className="text-xs text-muted-foreground">Loading replies…</p>
                      ) : (repliesByParent[c.id] ?? []).length === 0 ? (
                        <p className="text-xs text-muted-foreground">No replies yet.</p>
                      ) : (
                        (repliesByParent[c.id] ?? []).map((r) => (
                          <div key={r.id}>
                            <Comment
                              comment={r}
                              roleListItem
                              onReply={(cm) => {
                                const gate = canReply(cm);
                                if (!gate.allowed) {
                                  toast({ title: gate.reason ?? 'Reply not allowed.' });
                                  return;
                                }
                                // replying to a level-1 reply -> still insert under it
                                setReplyTo(cm);
                                setReplyToUserOverride(null);
                                const el = document.getElementById(
                                  'post-standalone-composer'
                                ) as HTMLInputElement | null;
                                el?.focus();
                              }}
                              onViewReplies={() => toggleReplies(r)}
                              repliesOpen={!!openParents[r.id]}
                              replyCountOverride={(repliesByParent[r.id] ?? null)?.length}
                            />

                            {/* Depth 2 replies (flat under same level-1 parent) */}
                            {openParents[r.id] && (
                              <div className="mt-2 ml-2 space-y-3" role="list">
                                {loadingReplies[r.id] && !repliesByParent[r.id] ? (
                                  <p className="text-xs text-muted-foreground">Loading replies…</p>
                                ) : (repliesByParent[r.id] ?? []).length === 0 ? (
                                  <p className="text-xs text-muted-foreground">No replies yet.</p>
                                ) : (
                                  (repliesByParent[r.id] ?? []).map((rr) => (
                                    <Comment
                                      key={rr.id}
                                      comment={rr}
                                      roleListItem
                                      onReply={() => {
                                        // depth-2 reply -> insert under level-1 parent (r), but address rr.authorId
                                        setReplyTo(r);
                                        setReplyToUserOverride(rr.authorId ?? null);
                                        const el = document.getElementById(
                                          'post-standalone-composer'
                                        ) as HTMLInputElement | null;
                                        el?.focus();
                                      }}
                                    />
                                  ))
                                )}
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              ))
            ) : (
              <p className="text-muted-foreground">No comments yet.</p>
            )}
          </div>
        </section>
      </main>

      {/* Composer (fixed at bottom) */}
      <footer className="sticky bottom-0 z-10 border-t bg-background p-3 pb-[calc(env(safe-area-inset-bottom)+12px)]">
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
              id="post-standalone-composer"
              value={text}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setText(e.target.value)}
              onCompositionStart={() => setIsComposing(true)}
              onCompositionEnd={() => setIsComposing(false)}
              placeholder={
                replyTo
                  ? `Replying to ${replyToUserOverride
                      ? // show override name if we can resolve it quickly
                        (Object.values(repliesByParent)
                          .flat()
                          .find((x) => x.authorId === replyToUserOverride)?.author?.name ??
                          comments.find((x) => x.authorId === replyToUserOverride)?.author?.name ??
                          replyTo.author?.name ??
                          'user')
                      : replyTo.author?.name ?? 'user'}…`
                  : 'Add a comment…'
              }
              className="flex-1"
              inputMode="text"
              disabled={pending}
            />
            {replyTo && (
              <button
                type="button"
                className="text-xs mr-1 underline text-muted-foreground"
                onClick={() => {
                  setReplyTo(null);
                  setReplyToUserOverride(null);
                }}
              >
                Cancel reply
              </button>
            )}
            <Button size="sm" type="submit" disabled={!text.trim() || pending}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
              <span className="sr-only">Post {replyTo ? 'reply' : 'comment'}</span>
            </Button>
          </form>
        ) : (
          <div className="text-sm text-muted-foreground text-center">Sign in to comment.</div>
        )}
      </footer>
    </div>
  );
}
