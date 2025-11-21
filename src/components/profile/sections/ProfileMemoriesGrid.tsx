// src/components/profile/sections/ProfileMemoriesGrid.tsx
'use client';

import * as React from 'react';
import type { Post } from '@/types/post';
import Image from 'next/image';

export type MemoryItem = { id: string; thumbUrl: string | null };

type BaseProps = {
  title?: string;
  className?: string;
  onOpenMemory?: (id: string) => void;
};

// Accept either precomputed `items` OR raw `posts`
type ItemsProps = BaseProps & { items: MemoryItem[]; posts?: never };
type PostsProps = BaseProps & { posts: Post[]; items?: never };

export type ProfileMemoriesGridProps = ItemsProps | PostsProps;

function toMemoryItems(posts: Post[] | undefined): MemoryItem[] {
  if (!posts?.length) return [];
  return posts.map((p) => {
    // Try common fields for a thumbnail
    const thumb =
    (p as any).thumbnailUrl ??
    (p as any).imageUrl ??
    (
      (Array.isArray((p as any).images) && (p as any).images[0]) ||
      (Array.isArray((p as any).media) && (p as any).media[0]?.url)
    ) ??
    null;

    return { id: String((p as any).id ?? (p as any).postId ?? ''), thumbUrl: thumb ?? null };
  });
}

export function ProfileMemoriesGrid(props: ProfileMemoriesGridProps) {
  const { title = 'Memories', className, onOpenMemory } = props;

  // Prefer explicit items if provided; otherwise derive from posts
  const items = React.useMemo<MemoryItem[]>(() => {
    if ('items' in props && Array.isArray(props.items)) return props.items;
    if ('posts' in props && Array.isArray(props.posts)) return toMemoryItems(props.posts);
    return [];
  }, [props]);

  return (
    <section className={className}>
      <h2 className="text-m font-bold font-headline mb-1">{title}</h2>

      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground italic">No memories yet.</p>
      ) : (
        <div className="grid grid-cols-3 gap-1">
          {items.map((m) => (
            <button
              key={m.id}
              type="button"
              className="aspect-square overflow-hidden rounded-md border hover:bg-muted/40"
              onClick={() => onOpenMemory?.(m.id)}
              aria-label="Open memory"
            >
              {m.thumbUrl ? (
                <Image
                  src={m.thumbUrl}
                  alt=""
                  className="size-full object-cover"
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="size-full bg-muted" />
              )}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
