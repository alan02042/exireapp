// src/components/comments/CommentsSheet.tsx
/* eslint-disable tailwindcss/classnames-order */
'use client';

import * as React from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogClose,
  DialogTitle,
} from '@/components/ui/dialog';
import { ChevronDown, Send, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { useAuth } from '@/lib/auth';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { Comment as CommentRow } from '@/components/feed/Comment';
import {
  createComment,
  createReply, // wraps createComment
  fetchCommentsForPost,
  updateComment,
  deleteComment,
  canReply,
} from '@/services/comment-service';
import { useToast } from '@/hooks/use-toast';

import type { CommentDoc as CommentType } from '@/types/comment';
import type { FireTimestamp, MinimalAuthor } from '@/types/post';

function toFireTimestamp(d: Date): FireTimestamp {
  const ms = d.getTime();
  return { seconds: Math.floor(ms / 1000), nanoseconds: (ms % 1000) * 1_000_000 };
}

const safeString = (v?: string | null) => (typeof v === 'string' ? v : '');
const normalizeHandle = (h?: string | null) => safeString(h).replace(/^@+/, '').trim();

type Props = {
  postId: string;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  initialComments?: CommentType[];
  onCommentAdded?: (c: CommentType) => void;
};

export default function CommentsSheet({
  postId,
  open,
  onOpenChange,
  initialComments,
  onCommentAdded,
}: Props) {
  const { currentUser } = useAuth();
  const { toast } = useToast();

  const [comments, setComments] = React.useState<CommentType[]>(() => initialComments ?? []);
  const [pending, setPending] = React.useState(false);
  const [text, setText] = React.useState('');
  const [loaded, setLoaded] = React.useState(Boolean(initialComments?.length));
  const [isComposing, setIsComposing] = React.useState(false);

  // When replying, we keep the *parent* comment we’ll insert under…
  const [replyTo, setReplyTo] = React.useState<CommentType | null>(null);
  // …and an optional override for *who* we’re replying to (e.g., a depth-2 author)
  const [replyToUserOverride, setReplyToUserOverride] = React.useState<string | null>(null);

  // Replies state (works for depth 0 and depth 1 parents)
  const [repliesByParent, setRepliesByParent] = React.useState<Record<string, CommentType[]>>({});
  const [loadingReplies, setLoadingReplies] = React.useState<Record<string, boolean>>({});
  const [openParents, setOpenParents] = React.useState<Record<string, boolean>>({});

  // Inline edit state
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editText, setEditText] = React.useState<string>('');
  const [editBusy, setEditBusy] = React.useState(false);

  const inputRef = React.useRef<HTMLInputElement>(null);
  const alive = React.useRef(true);
  React.useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Reset when postId/initialComments change
  React.useEffect(() => {
    setComments(initialComments ?? []);
    setLoaded(Boolean(initialComments?.length));
    setText('');
    setPending(false);
    setReplyTo(null);
    setReplyToUserOverride(null);

    setRepliesByParent({});
    setLoadingReplies({});
    setOpenParents({});
    setEditingId(null);
    setEditText('');
    setEditBusy(false);
  }, [postId, initialComments]);

  // Auto-focus on open
  React.useEffect(() => {
    if (open && currentUser) {
      const t = setTimeout(() => inputRef.current?.focus(), 50);
      return () => clearTimeout(t);
    }
  }, [open, currentUser]);

  // Lazy load top-level comments once per open (if not preloaded)
  React.useEffect(() => {
    if (!open || loaded) return;
    let ignore = false;
    (async () => {
      try {
        const data = await fetchCommentsForPost(postId);
        if (!ignore && alive.current) setComments(data);
      } catch (e) {
        console.error('[comments] load failed', e);
      } finally {
        if (!ignore && alive.current) setLoaded(true);
      }
    })();
    return () => {
      ignore = true;
    };
  }, [open, loaded, postId]);

  async function loadReplies(parentId: string) {
    if (repliesByParent[parentId] || loadingReplies[parentId]) return;
    setLoadingReplies((m) => ({ ...m, [parentId]: true }));
    try {
      const rows = await fetchCommentsForPost(postId, parentId);
      setRepliesByParent((m) => ({ ...m, [parentId]: rows }));

      // Update counts wherever the parent might live
      setComments((list) =>
        list.map((x) =>
          x.id === parentId ? { ...x, repliesCount: rows.length, replyCount: rows.length } : x,
        ),
      );
      setRepliesByParent((m) => {
        const copy = { ...m };
        for (const key of Object.keys(copy)) {
          copy[key] = copy[key].map((x) =>
            x.id === parentId ? { ...x, repliesCount: rows.length, replyCount: rows.length } : x,
          );
        }
        return copy;
      });
    } catch (e) {
      console.error('[comments] load replies failed', e);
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

  /* -------------------- EDIT / DELETE -------------------- */

  function handleEditStart(c: CommentType) {
    setEditingId(c.id);
    setEditText(c.text ?? '');
  }

  async function handleEditSave(c: CommentType, newText: string) {
    const trimmed = (newText ?? '').trim();
    if (!trimmed) return;
    if (trimmed === (c.text ?? '')) {
      setEditingId(null);
      setEditText('');
      return;
    }

    try {
      setEditBusy(true);
      await updateComment(c.postId, c.id, trimmed);

      setComments((list) => list.map((x) => (x.id === c.id ? { ...x, text: trimmed } : x)));
      if (c.parentId) {
        setRepliesByParent((m) => ({
          ...m,
          [c.parentId!]: (m[c.parentId!] ?? []).map((x) =>
            x.id === c.id ? { ...x, text: trimmed } : x,
          ),
        }));
      }

      setEditingId(null);
      setEditText('');
    } catch (e) {
      console.error(e);
      toast({ variant: 'destructive', title: 'Failed to update comment' });
    } finally {
      setEditBusy(false);
    }
  }

  function handleEditCancel() {
    setEditingId(null);
    setEditText('');
  }

  async function handleDelete(c: CommentType) {
    const isReply = !!c.parentId;
    const prevComments = comments;
    const prevReplies = repliesByParent[c.parentId ?? ''] ?? [];

    if (isReply) {
      setRepliesByParent((m) => ({
        ...m,
        [c.parentId!]: (m[c.parentId!] ?? []).filter((x) => x.id !== c.id),
      }));
      setComments((list) =>
        list.map((x) =>
          x.id === c.parentId
            ? {
                ...x,
                repliesCount: Math.max(
                  0,
                  ((x as any).repliesCount ?? (x as any).replyCount ?? 0) - 1,
                ),
                replyCount: Math.max(
                  0,
                  ((x as any).replyCount ?? (x as any).repliesCount ?? 0) - 1,
                ),
              }
            : x,
        ),
      );
    } else {
      setComments((list) => list.filter((x) => x.id !== c.id));
      setRepliesByParent((m) => {
        const { [c.id]: _drop, ...rest } = m;
        return rest;
      });
      setOpenParents((m) => {
        const { [c.id]: _drop2, ...rest } = m;
        return rest;
      });
    }

    try {
      await deleteComment(c.postId, c.id);
    } catch (e) {
      console.error(e);
      if (isReply) {
        setRepliesByParent((m) => ({ ...m, [c.parentId!]: prevReplies }));
        setComments(prevComments);
      } else {
        setComments(prevComments);
      }
      toast({ variant: 'destructive', title: 'Failed to delete comment' });
    }
  }

  /* -------------------- SEND -------------------- */

  async function handleSend() {
    const value = text.trim();
    if (!value || !currentUser || pending) return;

    const userId = (currentUser as any).uid ?? (currentUser as any).id;
    if (!userId) return;

    // If replying, we keep depth <= 2 (server also enforces).
    if (replyTo) {
      const gate = canReply(replyTo);
      if (!gate.allowed) {
        toast({ title: gate.reason ?? 'Reply not allowed.' });
        return;
      }
    }

    setPending(true);
    let optimistic: CommentType | null = null;

    try {
      if (replyTo) {
        // Insert under the selected parent (level-1); mention the override if present
        await createReply(
          postId,
          replyTo.id,
          value,
          replyToUserOverride ?? replyTo.authorId ?? null,
        );

        // bump parent counters locally in both places where it might live
        setComments((list) =>
          list.map((c) =>
            c.id === replyTo.id
              ? {
                  ...c,
                  repliesCount: Math.max(
                    0,
                    ((c as any).repliesCount ?? (c as any).replyCount ?? 0) + 1,
                  ),
                  replyCount: Math.max(
                    0,
                    ((c as any).replyCount ?? (c as any).repliesCount ?? 0) + 1,
                  ),
                }
              : c,
          ),
        );
        setRepliesByParent((m) => {
          const copy = { ...m };
          for (const key of Object.keys(copy)) {
            copy[key] = copy[key].map((c) =>
              c.id === replyTo.id
                ? {
                    ...c,
                    repliesCount: Math.max(
                      0,
                      ((c as any).repliesCount ?? (c as any).replyCount ?? 0) + 1,
                    ),
                    replyCount: Math.max(
                      0,
                      ((c as any).replyCount ?? (c as any).repliesCount ?? 0) + 1,
                    ),
                  }
                : c,
            );
          }
          return copy;
        });

        setOpenParents((m) => ({ ...m, [replyTo.id]: true }));
        const rows = await fetchCommentsForPost(postId, replyTo.id);
        setRepliesByParent((m) => ({ ...m, [replyTo.id]: rows }));
        setReplyTo(null);
        setReplyToUserOverride(null);
        setText('');
        return;
      }

      // top-level comment optimistic
      const optimisticId =
        globalThis.crypto?.randomUUID?.() ??
        `opt-${Date.now()}-${Math.random().toString(36).slice(2)}`;

      const now = new Date();
      const optimisticAuthor: MinimalAuthor = {
        uid: userId,
        name: safeString((currentUser as any).name) || 'You',
        handle: normalizeHandle((currentUser as any).handle),
        avatarUrl: (currentUser as any).avatarUrl ?? null,
        photoURL:
          (currentUser as any).photoURL ?? (currentUser as any).avatarUrl ?? null,
      };

      optimistic = {
        id: optimisticId,
        postId,
        authorId: userId,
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
        depth: 0,
        rootId: null,
      };

      if (alive.current) {
        setComments((c) => [...c, optimistic!]); // keep your order preference
        setText('');
      }

      const { id: realId } = await createComment(postId, { text: value });

      if (alive.current) {
        setComments((c) =>
          c.map((it) => (it.id === optimisticId ? { ...it, id: realId } : it)),
        );
        onCommentAdded?.({ ...optimistic, id: realId });
      }
    } catch (e) {
      console.error('[comments] send failed', e);
      if (optimistic && alive.current) {
        setComments((c) => c.filter((x) => x.id !== optimistic!.id));
        setText(value);
      }
      toast({
        variant: 'destructive',
        title: 'Failed to post comment',
        description: 'Please try again.',
      });
    } finally {
      if (alive.current) setPending(false);
    }
  }

  /* -------------------- RENDER -------------------- */

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        key={postId}
        id={`comments-sheet-${postId}`}
        className={cn(
          'fixed inset-0 m-0 h-svh w-svw max-w-none rounded-none bg-background p-0',
          'grid grid-rows-[auto,1fr,auto] translate-x-0 translate-y-0',
          'sm:inset-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2',
          'sm:rounded-xl sm:border sm:shadow-lg',
          'sm:h-[min(85vh,680px)] sm:w-[min(90vw,720px)] md:h-[min(85vh,720px)] md:w-[min(90vw,840px)]',
        )}
        style={{ height: '100dvh' }}
      >
        <DialogTitle className="sr-only">Comments</DialogTitle>

        <DialogHeader className="sticky top-0 z-10 border-b bg-background">
          <div className="flex items-center justify-center py-2">
            <div className="h-1.5 w-12 rounded-full bg-muted" aria-hidden />
          </div>
          <div className="flex items-center px-4 pb-3">
            <DialogClose asChild>
              <button
                type="button"
                className="sm:hidden -ml-2 rounded-md p-2 hover:bg-muted"
                aria-label="Close comments"
              >
                <ChevronDown className="size-5" />
              </button>
            </DialogClose>
            <span className="mx-auto font-medium" aria-hidden="true">
              Comments
            </span>
            <span className="w-5" aria-hidden />
          </div>
        </DialogHeader>

        <div
          className="min-h-0 overflow-y-auto space-y-4 px-4 py-3"
          role="list"
          aria-live="polite"
        >
          {comments.length === 0 ? (
            <p className="text-sm text-muted-foreground">Be the first to comment.</p>
          ) : (
            comments.map((c) => (
              <div key={c.id}>
                <CommentRow
                  comment={c}
                  replyCountOverride={(repliesByParent[c.id] ?? null)?.length}
                  roleListItem
                  onReply={(cm) => {
                    // replying to a level-1 comment -> insert under it, normal behavior
                    setReplyTo(cm);
                    setReplyToUserOverride(null);
                    setTimeout(() => inputRef.current?.focus(), 0);
                  }}
                  onViewReplies={() => toggleReplies(c)}
                  repliesOpen={!!openParents[c.id]}
                  onEdit={handleEditStart}
                  onDelete={handleDelete}
                  isEditing={editingId === c.id}
                  draftText={editingId === c.id ? editText : undefined}
                  onChangeDraft={setEditText}
                  onSaveEdit={(cm) => handleEditSave(cm, editText)}
                  onCancelEdit={handleEditCancel}
                  editBusy={editBusy}
                />

                {/* Depth 1 replies */}
                {openParents[c.id] && (
                  <div className="ml-2 mt-2 space-y-3" role="list">
                    {loadingReplies[c.id] && !repliesByParent[c.id] ? (
                      <p className="text-xs text-muted-foreground">Loading replies…</p>
                    ) : (repliesByParent[c.id] ?? []).length === 0 ? (
                      <p className="text-xs text-muted-foreground">No replies yet.</p>
                    ) : (
                      (repliesByParent[c.id] ?? []).map((r) => (
                        <div key={r.id}>
                          <CommentRow
                            comment={r}
                            roleListItem
                            onReply={(cm) => {
                              // replying to a level-1 reply -> still insert under it, normal
                              const gate = canReply(cm);
                              if (!gate.allowed) {
                                toast({ title: gate.reason ?? 'Reply not allowed.' });
                                return;
                              }
                              setReplyTo(cm);
                              setReplyToUserOverride(null);
                              setTimeout(() => inputRef.current?.focus(), 0);
                            }}
                            onViewReplies={() => toggleReplies(r)}
                            repliesOpen={!!openParents[r.id]}
                            replyCountOverride={
                              (repliesByParent[r.id] ?? null)?.length
                            }
                            onEdit={handleEditStart}
                            onDelete={handleDelete}
                            isEditing={editingId === r.id}
                            draftText={editingId === r.id ? editText : undefined}
                            onChangeDraft={setEditText}
                            onSaveEdit={(cm) => handleEditSave(cm, editText)}
                            onCancelEdit={handleEditCancel}
                            editBusy={editBusy}
                          />

                          {/* Depth 2 replies (flat under the same level-1 parent) */}
                          {openParents[r.id] && (
                            <div className="ml-2 mt-2 space-y-3" role="list">
                              {loadingReplies[r.id] && !repliesByParent[r.id] ? (
                                <p className="text-xs text-muted-foreground">
                                  Loading replies…
                                </p>
                              ) : (repliesByParent[r.id] ?? []).length === 0 ? (
                                <p className="text-xs text-muted-foreground">
                                  No replies yet.
                                </p>
                              ) : (
                                (repliesByParent[r.id] ?? []).map((rr) => (
                                  <CommentRow
                                    key={rr.id}
                                    comment={rr}
                                    roleListItem
                                    onReply={() => {
                                      // We’re replying to a depth-2 item -> insert under its level-1 parent (r),
                                      // but address/notify rr.authorId.
                                      setReplyTo(r);
                                      setReplyToUserOverride(rr.authorId ?? null);
                                      setTimeout(
                                        () => inputRef.current?.focus(),
                                        0,
                                      );
                                    }}
                                    onEdit={handleEditStart}
                                    onDelete={handleDelete}
                                    isEditing={editingId === rr.id}
                                    draftText={
                                      editingId === rr.id ? editText : undefined
                                    }
                                    onChangeDraft={setEditText}
                                    onSaveEdit={(cm) =>
                                      handleEditSave(cm, editText)
                                    }
                                    onCancelEdit={handleEditCancel}
                                    editBusy={editBusy}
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
          )}
        </div>

        <div className="border-t bg-background p-3 pb-[calc(env(safe-area-inset-bottom)+12px)]">
          {currentUser ? (
            <form
              className="flex-1"
              aria-busy={pending ? 'true' : 'false'}
              onSubmit={(e) => {
                e.preventDefault();
                if (!isComposing) handleSend();
              }}
            >
              <div className="flex items-start gap-2">
                <UserAvatar user={currentUser} />
                <div className="flex-1">
                  {replyTo && (
                    <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
                      <span>
                        Replying to{' '}
                        {replyToUserOverride
                          ? // try to resolve the override’s name from what we have
                            (Object.values(repliesByParent)
                              .flat()
                              .find((x) => x.authorId === replyToUserOverride)
                              ?.author?.name ??
                              comments.find(
                                (x) => x.authorId === replyToUserOverride,
                              )?.author?.name ??
                              replyTo.author?.name ??
                              'user')
                          : replyTo.author?.name ?? 'user'}
                      </span>
                      <button
                        type="button"
                        className="underline"
                        onClick={() => {
                          setReplyTo(null);
                          setReplyToUserOverride(null);
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                  <div className="flex items-end gap-2">
                    <Input
                      ref={inputRef}
                      value={text}
                      onChange={(
                        e: React.ChangeEvent<HTMLInputElement>,
                      ) => setText(e.target.value)}
                      onCompositionStart={() => setIsComposing(true)}
                      onCompositionEnd={() => setIsComposing(false)}
                      onKeyDown={(
                        e: React.KeyboardEvent<HTMLInputElement>,
                      ) => {
                        if (e.key === 'Escape' && replyTo) {
                          e.preventDefault();
                          setReplyTo(null);
                          setReplyToUserOverride(null);
                        }
                      }}
                      placeholder={replyTo ? 'Write a reply…' : 'Add a comment…'}
                      className="flex-1"
                      inputMode="text"
                      disabled={pending}
                    />
                    <Button
                      size="sm"
                      type="submit"
                      disabled={!text.trim() || pending}
                      aria-disabled={!text.trim() || pending}
                    >
                      {pending ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Send className="size-4" />
                      )}
                      <span className="sr-only">
                        Post {replyTo ? 'reply' : 'comment'}
                      </span>
                    </Button>
                  </div>
                </div>
              </div>
            </form>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">
                Sign in to add a comment.
              </p>
              <Button size="sm" onClick={() => onOpenChange(false)}>
                Close
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
