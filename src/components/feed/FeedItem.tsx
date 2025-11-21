// src/components/feed/FeedItem.tsx
'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { getAuth } from 'firebase/auth';

import type { Post } from '@/types/post';
import { getOptimizedImageUrl } from '@/lib/image-utils';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import {
  MessageCircle,
  Heart,
  MoreVertical,
  Flag,
  Share2,
  Link as LinkIcon,
  Send,
  Edit,
  Trash2,
} from 'lucide-react';

import { useToast } from '@/hooks/use-toast';
import { toggleLikeOnPost } from '@/services/post-client';
import { EditPostModal } from './EditPostModal';
import { ImageLightbox } from '../ui/ImageLightbox';
import { useAuth } from '@/lib/auth';
import { timeAgo as timeAgoHelper } from '@/lib/dates';
import CommentsSheet from '@/components/comments/CommentsSheet';
import { ActionIcon } from '@/components/ui/ActionIcon';
import { FollowBusinessButton } from '@/components/business/FollowBusinessButton';
import { prefetchSafe } from '@/lib/prefetch-safe';

interface FeedItemProps {
  post: Post;
  onUpdatePostInFeed: (updatedPost: Post) => void;
  onDeletePostInFeed: (postId: string) => void;
}

const safeString = (v?: string | null) => (typeof v === 'string' ? v : '');

export function FeedItem({ post, onUpdatePostInFeed, onDeletePostInFeed }: FeedItemProps) {
  const { toast } = useToast();
  const [isEditing, setIsEditing] = useState(false);
  const [lightboxImageUrl, setLightboxImageUrl] = useState<string | null>(null);
  const { currentUser } = useAuth();

  const currentUserId = currentUser?.uid ?? (currentUser as any)?.id ?? '';

  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();

  // ✅ Use a stable string for params so memos don’t thrash
  const searchString = useMemo(() => search.toString(), [search]);

  // open/close the comments sheet via URL param
  const isOpen = search.get('comments') === post.id;
  const openComments = () => {
    const params = new URLSearchParams(searchString);
    params.set('comments', post.id);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };
  const closeComments = () => {
    const params = new URLSearchParams(searchString);
    params.delete('comments');
    router.replace(params.size ? `${pathname}?${params.toString()}` : pathname, {
      scroll: false,
    });
  };

  // —— Safe derived fields (tolerate legacy + denormalized) ——
  const authorName = safeString(post.author?.name) || 'Unknown';
  const authorUid = post.author?.uid ?? (post as any).authorId ?? '';
  const authorAvatar =
    post.author?.avatarUrl ?? post.author?.photoURL ?? (post as any).authorAvatarUrl ?? null;

  const businessUid = (post.author as any)?.uid ?? (post as any)?.authorId ?? null;

  const isBusinessAuthor =
    ['business', 'business-admin'].includes((post.author as any)?.role) ||
    !!(post.author as any)?.businessVerified ||
    (post as any)?.authorType === 'business';

  const showFollow =
    isBusinessAuthor && !!businessUid && !!currentUserId && currentUserId !== String(businessUid);

  const ago = timeAgoHelper(post.createdAt);
  const commentsCount =
    typeof post.commentsCount === 'number' ? post.commentsCount : post.comments?.length ?? 0;

  // likes (normalize canonical + legacy)
  const initialLikesCount = Math.max(
    0,
    (post as any).likesCount ?? (post as any).likeCount ?? (post as any).likes ?? 0
  );
  const initialViewerHasLiked = (() => {
    if (typeof (post as any).viewerHasLiked === 'boolean') return !!(post as any).viewerHasLiked;
    if (!currentUserId) return false;
    const likedBy: string[] = Array.isArray((post as any).likedBy) ? (post as any).likedBy : [];
    return likedBy.includes(currentUserId);
  })();

  const [likesCount, setLikesCount] = useState<number>(initialLikesCount);
  const [viewerHasLiked, setViewerHasLiked] = useState<boolean>(initialViewerHasLiked);
  const [likeBusy, setLikeBusy] = useState(false);

  const handleLike = async () => {
    if (!currentUserId) {
      toast({ title: 'Please sign in to like posts.' });
      return;
    }
    if (likeBusy) return;

    setLikeBusy(true);

    // optimistic UI
    const prevLiked = viewerHasLiked;
    const prevCount = likesCount;
    const nextLiked = !prevLiked;
    const nextCount = Math.max(0, prevCount + (nextLiked ? 1 : -1));

    setViewerHasLiked(nextLiked);
    setLikesCount(nextCount);

    // Push optimistic to parent feed (canonical fields)
    onUpdatePostInFeed({ ...post, likesCount: nextCount, viewerHasLiked: nextLiked });

    try {
      const res = await toggleLikeOnPost(post.id);
      // tolerate old & new shapes
      const serverLiked = (res as any).viewerHasLiked ?? (res as any).liked ?? nextLiked;
      const serverCount = (res as any).likesCount ?? (res as any).likeCount ?? nextCount;

      setViewerHasLiked(!!serverLiked);
      setLikesCount(Math.max(0, Number(serverCount) || 0));

      onUpdatePostInFeed({
        ...post,
        likesCount: Math.max(0, Number(serverCount) || 0),
        viewerHasLiked: !!serverLiked,
      });
    } catch (e) {
      // rollback
      setViewerHasLiked(prevLiked);
      setLikesCount(prevCount);
      onUpdatePostInFeed(post);
      console.error('[like] toggle failed', e);
      toast({ variant: 'destructive', title: 'Error', description: 'Failed to update like.' });
    } finally {
      setLikeBusy(false);
    }
  };

  // ✅ Stable share URL memo (uses searchString, not the object)
  const shareUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    const base = `${window.location.origin}${pathname}${
      searchString ? `?${searchString}` : ''
    }`;
    return `${base}#post-${post.id}`;
  }, [pathname, searchString, post.id]);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      /** noop */
    } finally {
      toast({ title: 'Link copied to clipboard' });
    }
  };

  const nativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Post', url: shareUrl });
      } catch {
        /* user cancelled */
      }
    } else {
      copyLink();
    }
  };

  const handleDelete = async () => {
    if (!currentUserId || authorUid !== currentUserId) return;

    try {
      const auth = getAuth();
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch(`/api/posts/${post.id}/delete`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) throw new Error();
      onDeletePostInFeed(post.id);
      toast({ title: 'Post deleted' });
    } catch {
      toast({ variant: 'destructive', title: 'Failed to delete post' });
    }
  };

  return (
    <>
      <Card
        id={`post-${post.id}`}
        className="mb-4 w-full overflow-hidden rounded-2xl shadow-sm"
      >
        <CardHeader className="flex flex-row items-center gap-3 px-4 py-3">
          {/* ✅ supply photoURL to satisfy UserAvatar type */}
          <UserAvatar
            user={{
              name: authorName,
              avatarUrl: authorAvatar,
              photoURL: authorAvatar,
            }}
          />
          <div className="min-w-0 flex-1">
            <Link
              href={authorUid ? `/profile/${authorUid}` : '#'}
              className="block truncate font-semibold hover:underline"
              prefetch={false}
              aria-disabled={!authorUid}
              onMouseEnter={() => {
                if (authorUid) prefetchSafe(router, `/profile/${authorUid}`, 300);
              }}
            >
              {authorName}
            </Link>
            <span className="block text-xs text-muted-foreground">{ago}</span>
          </div>

          {/* Follow/Unfollow for business authors */}
          {showFollow && (
            <div className="mr-1">
              <FollowBusinessButton businessUid={String(businessUid)} />
            </div>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="xs" aria-label="Post menu">
                <MoreVertical className="size-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {authorUid === currentUserId && (
                <>
                  <DropdownMenuItem onSelect={() => setIsEditing(true)}>
                    <Edit className="mr-2 size-4" />
                    Edit Post
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={handleDelete}>
                    <Trash2 className="mr-2 size-4" />
                    Delete Post
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                </>
              )}
              <DropdownMenuItem onSelect={() => toast({ title: 'Report submitted' })}>
                <Flag className="mr-2 size-4" />
                Report Post
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={nativeShare}>
                <Share2 className="mr-2 size-4" />
                Share…
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={copyLink}>
                <LinkIcon className="mr-2 size-4" />
                Copy link
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={copyLink}>
                <Send className="mr-2 size-4" />
                Send
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </CardHeader>

        <CardContent className="px-4 pb-3 pt-0">
          <p className="mb-3 whitespace-pre-wrap break-words">{post.content}</p>

          <CommentsSheet
            postId={post.id}
            open={isOpen}
            onOpenChange={(v) => (v ? openComments() : closeComments())}
            onCommentAdded={() => {
              const next =
                (typeof post.commentsCount === 'number'
                  ? post.commentsCount
                  : post.comments?.length ?? 0) + 1;

              onUpdatePostInFeed({ ...post, commentsCount: next });
            }}
          />

          {post.imageUrl && (
            <button
              type="button"
              className="relative w-full overflow-hidden rounded-lg aspect-video cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2"
              onClick={() => setLightboxImageUrl(post.imageUrl || null)}
              aria-label="Open image in full view"
            >
              <Image
                src={getOptimizedImageUrl(post.imageUrl, '1024x1024')}
                alt="Post image"
                fill
                sizes="(max-width: 672px) 100vw, 672px"
                style={{ objectFit: 'cover' }}
              />
            </button>
          )}

          {post.linkUrl && (
            <div className="mt-2">
              <a
                href={post.linkUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="break-all text-sm text-primary hover:underline"
              >
                {post.linkUrl}
              </a>
            </div>
          )}
        </CardContent>

        <CardFooter className="border-t p-2 sm:p-3">
          <div className="grid w-full grid-cols-3">
            <ActionIcon
              onClick={handleLike}
              disabled={likeBusy}
              aria-label={`${likesCount} ${likesCount === 1 ? 'Like' : 'Likes'}`}
              className="h-9 w-full justify-center"
            >
              <Heart
                className={`size-4 ${viewerHasLiked ? 'text-red-500' : ''}`}
                fill={viewerHasLiked ? 'currentColor' : 'none'}
              />
              <span className="tabular-nums text-xs sm:text-sm">{likesCount}</span>
              <span className="text-[11px] text-foreground/80 sm:text-sm">
                {likesCount === 1 ? 'Like' : 'Likes'}
              </span>
            </ActionIcon>

            <ActionIcon
              onClick={openComments}
              aria-expanded={isOpen}
              aria-controls={`comments-sheet-${post.id}`}
              aria-label={`${commentsCount} ${commentsCount === 1 ? 'comment' : 'comments'}`}
              className="h-9 w-full justify-center"
            >
              <MessageCircle className="size-4" />
              <span className="tabular-nums text-xs sm:text-sm">{commentsCount}</span>
              <span className="text-[11px] text-foreground/80 sm:text-sm">
                {commentsCount === 1 ? 'Comment' : 'Comments'}
              </span>
            </ActionIcon>

            <ActionIcon
              onClick={nativeShare}
              aria-label="Share post"
              className="h-9 w-full justify-center"
            >
              <Share2 className="size-4" />
              <span className="text-[11px] text-foreground/80 sm:text-sm">Share</span>
            </ActionIcon>
          </div>
        </CardFooter>
      </Card>

      {isEditing && (
        <EditPostModal
          isOpen={isEditing}
          onOpenChange={setIsEditing}
          post={post}
          onPostUpdated={(updatedPost) => {
            onUpdatePostInFeed(updatedPost);
            setIsEditing(false);
          }}
        />
      )}

      {lightboxImageUrl && (
        <ImageLightbox imageUrl={lightboxImageUrl} onClose={() => setLightboxImageUrl(null)} />
      )}
    </>
  );
}
