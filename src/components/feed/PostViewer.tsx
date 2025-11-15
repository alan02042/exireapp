// src/components/feed/PostViewer.tsx
'use client';

import React, {
  useMemo,
  useState,
  useEffect,
  type ReactNode,
  isValidElement,
  cloneElement,
} from 'react';
import dynamic from 'next/dynamic';
import { MessageCircle } from 'lucide-react';
import type { Post } from '@/types/post';
import { ActionIcon } from '@/components/ui/ActionIcon';

const PostDetailModal = dynamic(
  () => import('./PostDetailModal').then((m) => m.PostDetailModal),
  {
    loading: () => (
      <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
        {/* Keep the loader minimal; ActionIcon handles button styling elsewhere */}
        <svg
          className="h-10 w-10 text-white animate-spin"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
        </svg>
      </div>
    ),
    ssr: false,
  }
);

interface PostViewerProps {
  post: Post;
  /** Optional custom trigger; we'll inject onClick + aria-label */
  children?: ReactNode;
}

// local helpers (align with server-side normalization)
const safeString = (v?: string | null) => (typeof v === 'string' ? v : '');
const normalizeHandle = (h?: string | null) => safeString(h).replace(/^@+/, '').trim();

export function PostViewer({ post, children }: PostViewerProps) {
  const [isModalOpen, setIsModalOpen] = useState(false);

  const initialCommentsCount = useMemo(() => {
    if (typeof post.commentsCount === 'number') return post.commentsCount;
    if (Array.isArray(post.comments)) return post.comments.length;
    return 0;
  }, [post.commentsCount, post.comments]);

  // local, optimistically-updatable count
  const [count, setCount] = useState<number>(initialCommentsCount);
  useEffect(() => setCount(initialCommentsCount), [initialCommentsCount]);

  const normalizedAuthor: Post['author'] = useMemo(() => {
    // Prefer canonical field; tolerate legacy fallbacks
    const uid = post.author?.uid ?? post.authorId ?? (post as any).authorId ?? '';
    return {
      uid,
      name: safeString(post.author?.name) || 'Anonymous', // fallback
      handle: normalizeHandle(post.author?.handle),
      avatarUrl: post.author?.avatarUrl ?? post.author?.photoURL ?? null,
      photoURL: post.author?.photoURL ?? null,
    };
  }, [post]);

  const openModal = () => setIsModalOpen(true);
  const closeModal = (v: boolean) => setIsModalOpen(v);

  const compactCount = useMemo(
    () => new Intl.NumberFormat(undefined, { notation: 'compact' }).format(count),
    [count]
  );
  const label = count === 1 ? '1 comment' : `${compactCount} comments`;

  // If a child trigger is provided, clone it and inject onClick + aria-label
  let trigger: ReactNode;
  if (children && isValidElement(children)) {
    const child = children as React.ReactElement<any>;
    const userOnClick = child.props?.onClick as ((e: any) => void) | undefined;
    const handleClick = (e: any) => {
      userOnClick?.(e);
      if (!e?.defaultPrevented) openModal();
    };
    trigger = cloneElement(child, {
      onClick: handleClick,
      'aria-label': child.props?.['aria-label'] ?? `Open post details — ${label}`,
    });
  } else {
    // Default trigger uses shared ActionIcon (no hover bg; blue ring on focus/active)
    trigger = (
      <ActionIcon size="md" onClick={openModal} aria-label={`Open post details — ${label}`}>
        <MessageCircle className="h-4 w-4" />
        <span className="text-xs sm:text-sm">{compactCount}</span>
      </ActionIcon>
    );
  }

  return (
    <div>
      {trigger}

      {isModalOpen && (
        <PostDetailModal
          post={{
            ...post,
            author: normalizedAuthor, // ensure name/handle are strings
            commentsCount: count,    // normalized + local
            comments: Array.isArray(post.comments) ? post.comments : [],
          }}
          isOpen={isModalOpen}
          onOpenChange={closeModal}
          // When a new top-level comment is created inside the modal, bump count
          onCommentAdded={() => setCount((c) => c + 1)}
        />
      )}
    </div>
  );
}
