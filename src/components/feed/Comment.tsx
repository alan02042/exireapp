// src/components/feed/Comment.tsx
'use client';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { CommentDoc as CommentType } from '@/types/comment';
import { MAX_REPLY_DEPTH, MAX_DIRECT_REPLIES } from '@/types/comment';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { parseMentions } from '@/lib/parseMentions';
import { useAuth } from '@/lib/auth';
import { toggleLikeOnComment } from '@/services/comment-service';
import { Heart, Reply, MoreHorizontal } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { ActionIcon } from '@/components/ui/ActionIcon';
import { prefetchSafe } from '@/lib/prefetch-safe';

function toDate(value: unknown): Date | null {
  if (!value) return null;

  if (value instanceof Date) return value;

  // Firestore Timestamp (toDate method)
  const tsAny = value as any;
  if (typeof tsAny?.toDate === 'function') {
    try {
      const d = tsAny.toDate();
      return d instanceof Date && !isNaN(d.getTime()) ? d : null;
    } catch {
      // ignore
    }
  }

  // String / number
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }

  // Duck-typed { seconds, nanoseconds }
  if (typeof tsAny?.seconds === 'number') {
    return new Date(
      tsAny.seconds * 1000 +
        Math.floor(((tsAny.nanoseconds as number | undefined) ?? 0) / 1e6)
    );
  }

  // Duck-typed { _seconds, _nanoseconds }
  if (typeof tsAny?._seconds === 'number') {
    return new Date(
      tsAny._seconds * 1000 +
        Math.floor(((tsAny._nanoseconds as number | undefined) ?? 0) / 1e6)
    );
  }

  return null;
}

function formatRelative(from: Date): string {
  const diffMs = Date.now() - from.getTime();
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  const mins = Math.round(diffMs / 60000);
  if (Math.abs(mins) < 60) return rtf.format(-mins, 'minute');
  const hours = Math.round(mins / 60);
  if (Math.abs(hours) < 24) return rtf.format(-hours, 'hour');
  const days = Math.round(hours / 24);
  if (Math.abs(days) < 30) return rtf.format(-days, 'day');
  const months = Math.round(days / 30);
  if (Math.abs(months) < 12) return rtf.format(-months, 'month');
  const years = Math.round(months / 12);
  return rtf.format(-years, 'year');
}

function useRelativeTime(date: Date | null) {
  const [, tick] = React.useState(0);
  React.useEffect(() => {
    if (!date) return;
    const id = setInterval(() => tick((t) => t + 1), 60_000);
    return () => clearInterval(id);
  }, [date]);
  return date ? formatRelative(date) : 'just now';
}

interface CommentProps {
  comment: CommentType & { viewerHasLiked?: boolean };
  replyCountOverride?: number;

  roleListItem?: boolean;
  onReply?: (c: CommentType) => void;
  onViewReplies?: (c: CommentType) => void;
  repliesOpen?: boolean;

  // owner actions
  onEdit?: (c: CommentType) => void;
  onDelete?: (c: CommentType) => void;

  // inline edit controls (managed by parent)
  isEditing?: boolean;
  draftText?: string;
  editBusy?: boolean;
  onChangeDraft?: (v: string) => void;
  onSaveEdit?: (c: CommentType, text: string) => void;
  onCancelEdit?: () => void;
}

export function Comment({
  comment,
  replyCountOverride,
  roleListItem,
  onReply,
  onViewReplies,
  repliesOpen = false,
  onEdit,
  onDelete,

  // edit props
  isEditing = false,
  draftText,
  editBusy = false,
  onChangeDraft,
  onSaveEdit,
  onCancelEdit,
}: CommentProps) {
  const { currentUser } = useAuth();
  const router = useRouter();

  // ------- depth & replies logic -------
  const depth: 0 | 1 | 2 = (typeof (comment as any).depth === 'number'
    ? (comment as any).depth
    : ((comment as any).parentId ? 1 : 0)) as 0 | 1 | 2;

  const baseReplyCount = Math.max(
    0,
    Number((comment as any).repliesCount ?? (comment as any).replyCount ?? 0)
  );
  const displayReplyCount =
    typeof replyCountOverride === 'number'
      ? Math.max(0, replyCountOverride)
      : baseReplyCount;

  const hasReplies = displayReplyCount > 0;
  const atMaxDepth = depth >= MAX_REPLY_DEPTH;
  const canAddMore = displayReplyCount < MAX_DIRECT_REPLIES;

  const indentClass = depth === 0 ? '' : depth === 1 ? 'pl-10' : 'pl-16';

  // ------- author & viewer -------
  const authorBlock = comment.author ?? (comment as any).user ?? null;
  const authorName = (authorBlock?.name as string | undefined) || 'Anonymous';
  const authorUid =
    (authorBlock?.uid as string | undefined) ??
    (comment.authorId as string | undefined) ??
    '';
  const hasProfile = Boolean(authorUid);
  const authorProfileUrl = hasProfile ? `/profile/${authorUid}` : '#';

  const viewerUid = (currentUser as any)?.uid ?? (currentUser as any)?.id ?? null;
  const isOwner =
    !!viewerUid &&
    (viewerUid === (comment.authorId as string | undefined) ||
      viewerUid === (authorBlock?.uid as string | undefined));

  // ------- createdAt / body parsing -------
  const timestampSource =
    (comment as any).timestamp ?? (comment as any).createdAt ?? null;

  const createdAt = React.useMemo(
    () => toDate(timestampSource),
    [timestampSource]
  );
  const rel = useRelativeTime(createdAt);
  const parsedBody = React.useMemo(
    () => parseMentions(comment.text ?? ''),
    [comment.text]
  );

  // ------- like state -------
  const likesFromComment =
    (comment as any).likesCount ?? (comment as any).likeCount ?? 0;
  const viewerHasLikedFromComment = !!(comment as any).viewerHasLiked;

  const [likeCount, setLikeCount] = React.useState(
    Math.max(0, likesFromComment)
  );
  const [liked, setLiked] = React.useState<boolean>(
    viewerHasLikedFromComment
  );
  const [likeBusy, setLikeBusy] = React.useState(false);

  React.useEffect(() => {
    setLikeCount(Math.max(0, likesFromComment));
  }, [comment.id, likesFromComment]);

  React.useEffect(() => {
    setLiked(viewerHasLikedFromComment);
  }, [comment.id, viewerHasLikedFromComment]);

  async function handleLike() {
    if (!currentUser || likeBusy) return;
    setLikeBusy(true);
    const prevLiked = liked;
    const prevCount = likeCount;

    const nextLiked = !prevLiked;
    const nextCount = Math.max(0, prevCount + (nextLiked ? 1 : -1));
    setLiked(nextLiked);
    setLikeCount(nextCount);

    try {
      const r = (await toggleLikeOnComment(comment.postId, comment.id)) as any;
      const serverLiked = r.viewerHasLiked ?? r.liked ?? nextLiked;
      const serverCount = Math.max(
        0,
        Number(r.likesCount ?? r.likeCount ?? nextCount) || 0
      );
      setLiked(!!serverLiked);
      setLikeCount(serverCount);
    } catch {
      setLiked(prevLiked);
      setLikeCount(prevCount);
    } finally {
      setLikeBusy(false);
    }
  }

  if (comment.deleted) {
    return (
      <div
        className={`flex items-start space-x-3 opacity-70 ${indentClass}`}
        role={roleListItem ? 'listitem' : undefined}
      >
        <UserAvatar
          user={{
            name: authorName,
            avatarUrl: authorBlock?.avatarUrl ?? null,
            photoURL: authorBlock?.photoURL ?? authorBlock?.avatarUrl ?? null,
          }}
          size="sm"
        />
        <div className="flex-1">
          <div className="rounded-lg bg-muted px-3 py-2 italic text-muted-foreground">
            Comment deleted
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            {createdAt ? (
              <time
                dateTime={createdAt.toISOString()}
                title={createdAt.toLocaleString()}
              >
                {rel}
              </time>
            ) : (
              <span>just now</span>
            )}
          </div>
        </div>
      </div>
    );
  }

  const canShowMenu = isOwner && (onEdit || onDelete) && !isEditing;

  return (
    <div
      className={`flex items-start space-x-3 ${indentClass}`}
      role={roleListItem ? 'listitem' : undefined}
      data-comment-id={comment.id}
    >
      <Link
        href={authorProfileUrl}
        aria-label={`Open ${authorName}'s profile`}
        aria-disabled={!hasProfile}
        className={!hasProfile ? 'pointer-events-none opacity-70' : undefined}
        prefetch={false}
        title={hasProfile ? `${authorName} • View profile` : undefined}
        onMouseEnter={() => {
          if (hasProfile) prefetchSafe(router, authorProfileUrl, 300);
        }}
      >
        <UserAvatar
          user={{
            name: authorName,
            avatarUrl: authorBlock?.avatarUrl ?? null,
            photoURL: authorBlock?.photoURL ?? authorBlock?.avatarUrl ?? null,
          }}
          size="sm"
        />
      </Link>

      <div className="flex-1">
        <div className="relative rounded-lg bg-muted px-3 py-2">
          {/* Owner menu */}
          {canShowMenu && (
            <div className="absolute right-1 top-1">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="rounded-md p-1 text-muted-foreground hover:bg-background"
                    aria-label="Comment menu"
                  >
                    <MoreHorizontal className="size-4" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-[160px]">
                  {onEdit && (
                    <DropdownMenuItem onClick={() => onEdit?.(comment)}>
                      Edit
                    </DropdownMenuItem>
                  )}
                  {onEdit && onDelete && <DropdownMenuSeparator />}
                  {onDelete && (
                    <DropdownMenuItem
                      className="text-red-600"
                      onClick={() => onDelete?.(comment)}
                    >
                      Delete
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}

          {hasProfile ? (
            <Link
              href={authorProfileUrl}
              className="text-sm font-semibold hover:underline"
              title={`View ${authorName}'s profile`}
              prefetch={false}
              onMouseEnter={() => {
                if (hasProfile) prefetchSafe(router, authorProfileUrl, 300);
              }}
            >
              {authorName}
            </Link>
          ) : (
            <span className="text-sm font-semibold">{authorName}</span>
          )}

          {/* Body / Inline editor */}
          {isEditing ? (
            <div className="mt-1">
              <textarea
                value={draftText ?? ''}
                onChange={(e) => onChangeDraft?.(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') onCancelEdit?.();
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    onSaveEdit?.(comment, draftText ?? '');
                  }
                }}
                aria-label="Edit comment"
                className="min-h-[64px] w-full resize-y rounded-md border bg-background px-2 py-1 text-sm leading-relaxed outline-none"
              />
              <div className="mt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  className="rounded-md px-2 py-1 text-xs hover:bg-muted"
                  onClick={onCancelEdit}
                  disabled={editBusy}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="rounded-md bg-primary px-2 py-1 text-xs text-primary-foreground disabled:opacity-50"
                  onClick={() => onSaveEdit?.(comment, draftText ?? '')}
                  disabled={
                    editBusy ||
                    !(draftText ?? '').trim() ||
                    (draftText ?? '') === (comment.text ?? '')
                  }
                >
                  Save
                </button>
              </div>
            </div>
          ) : (
            <div className="text-sm leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
              {parsedBody}
            </div>
          )}
        </div>

        {/* meta row */}
        {!isEditing && (
          <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
            {createdAt ? (
              <time
                dateTime={createdAt.toISOString()}
                title={createdAt.toLocaleString()}
              >
                {rel}
              </time>
            ) : (
              <span>just now</span>
            )}

            {/* Like */}
            <ActionIcon
              onClick={handleLike}
              disabled={!currentUser || likeBusy}
              aria-pressed={liked}
              aria-label={liked ? 'Unlike comment' : 'Like comment'}
              title={liked ? 'Unlike' : 'Like'}
              size="sm"
              className="px-1 py-0.5"
            >
              <Heart
                className={`size-3.5 ${liked ? 'text-red-500' : ''}`}
                fill={liked ? 'currentColor' : 'none'}
                aria-hidden
              />
              <span>{likeCount}</span>
            </ActionIcon>

            {/* Reply */}
            {onReply && (
              <ActionIcon
                onClick={() => onReply(comment)}
                disabled={!canAddMore}
                aria-label="Reply to this comment"
                title={
                  !canAddMore
                    ? `This thread has reached the max of ${MAX_DIRECT_REPLIES} replies.`
                    : atMaxDepth
                    ? 'Reply (will appear in this thread)'
                    : 'Reply'
                }
                size="sm"
                className="px-1 py-0.5"
              >
                <Reply className="size-3.5" aria-hidden />
                <span>Reply</span>
              </ActionIcon>
            )}

            {/* View replies */}
            {onViewReplies && hasReplies && depth < MAX_REPLY_DEPTH && (
              <ActionIcon
                onClick={() => onViewReplies(comment)}
                aria-expanded={repliesOpen}
                title={repliesOpen ? 'Hide' : 'Replies'}
                size="sm"
                className="px-1 py-0.5"
              >
                <span>
                  {repliesOpen ? 'Hide' : `Replies (${displayReplyCount})`}
                </span>
              </ActionIcon>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
