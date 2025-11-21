// src/components/feed/ActivityFeed.tsx
'use client';

import { useState, useEffect, useRef, useTransition, useCallback } from 'react';
import type { Post } from '@/types/post';
import { FeedItem } from './FeedItem';
import { Loader2 } from 'lucide-react';
import { Button } from '../ui/button';
import { useOnScreen } from '@/hooks/useOnScreen';

interface ActivityFeedProps {
  initialPosts: Post[];
  countryFilter?: string;      // e.g., "Canada" | ISO code etc. (server decides)
  blockedUserIds?: string[];
}

type FetchResult = { posts: Post[]; lastVisibleId: string | null };

async function fetchPostsFromApi(opts: {
  lastVisibleId: string | null;
  blockedUserIds: string[];
  country?: string;
  signal?: AbortSignal;
}): Promise<FetchResult> {
  const params = new URLSearchParams();
  if (opts.lastVisibleId) params.set('lastVisibleId', opts.lastVisibleId);
  if (opts.blockedUserIds.length) params.set('blockedUserIds', opts.blockedUserIds.join(','));
  if (opts.country) params.set('country', opts.country);

  const res = await fetch(`/api/posts?${params.toString()}`, { signal: opts.signal });
  if (!res.ok) throw new Error('Failed to fetch posts');
  return res.json();
}

export function ActivityFeed({
  initialPosts,
  countryFilter,
  blockedUserIds = [],
}: ActivityFeedProps) {
  // Keep a Set of seen IDs for O(1) dedupe while preserving array order
  const seenIdsRef = useRef<Set<string>>(new Set(initialPosts.map((p) => p.id)));

  const [posts, setPosts] = useState<Post[]>(initialPosts);
  const [lastVisibleId, setLastVisibleId] = useState<string | null>(
    initialPosts.length ? initialPosts[initialPosts.length - 1].id : null
  );
  const [hasMore, setHasMore] = useState<boolean>(true);

  // Infinite scroll trigger
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const isLoadMoreVisible = useOnScreen(loadMoreRef);

  // React 18 transition for nicer paint when appending
  const [isLoadingMore, startLoadingMore] = useTransition();

  // Abort controller for refetch on filter change/unmount
  const abortRef = useRef<AbortController | null>(null);

  // Prevent overlapping "load more" requests
  const loadingRef = useRef(false);

  // Reset feed when server re-sends different initialPosts (rare) or filters change
  useEffect(() => {
    seenIdsRef.current = new Set(initialPosts.map((p) => p.id));
    setPosts(initialPosts);
    setLastVisibleId(initialPosts.length ? initialPosts[initialPosts.length - 1].id : null);
    setHasMore(true);
  }, [initialPosts]);

  // If filters change client-side, refetch page 1
  useEffect(() => {
    // if neither filter exists, skip; server usually provided initialPosts already
    if (!countryFilter && blockedUserIds.length === 0) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    (async () => {
      try {
        const { posts: fresh, lastVisibleId: nextCursor } = await fetchPostsFromApi({
          lastVisibleId: null,
          blockedUserIds,
          country: countryFilter,
          signal: controller.signal,
        });
        seenIdsRef.current = new Set(fresh.map((p) => p.id));
        setPosts(fresh);
        setLastVisibleId(nextCursor);
        setHasMore(Boolean(nextCursor) && fresh.length > 0);
      } catch (e: any) {
        if (e?.name !== 'AbortError') {
          // optional: console.error('Refetch failed', e);
        }
      }
    })();

    return () => controller.abort();
  }, [countryFilter, blockedUserIds]);

  // Append posts safely with dedupe
  const appendPosts = useCallback((incoming: Post[]) => {
    if (!incoming.length) return incoming;
    const seen = seenIdsRef.current;
    const unique = incoming.filter((p) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    });
    if (unique.length) {
      setPosts((prev) => [...prev, ...unique]);
    }
    return unique;
  }, []);

  // Load more handler (uses current filters)
  const loadMorePosts = useCallback(async () => {
    if (!hasMore || loadingRef.current) return;

    loadingRef.current = true;
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const result = await fetchPostsFromApi({
        lastVisibleId,
        blockedUserIds,
        country: countryFilter,
        signal: controller.signal,
      });

      startLoadingMore(() => {
        const unique = appendPosts(result.posts);
        setLastVisibleId(result.lastVisibleId);
        // Prefer cursor presence; if API also returns hasMore, use that instead.
        setHasMore(Boolean(result.lastVisibleId) && unique.length > 0);
      });
    } catch (e: any) {
      if (e?.name !== 'AbortError') {
        // optional: console.error('Load more failed', e);
      }
    } finally {
      loadingRef.current = false;
    }
  }, [hasMore, lastVisibleId, blockedUserIds, countryFilter, appendPosts, startLoadingMore]);

  // ensure any in-flight load-more is cancelled on unmount
  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  // Optimistic “new post created” from elsewhere in the app
  useEffect(() => {
    function handleNewPost(e: Event) {
      const custom = e as CustomEvent<Post>;
      const post = custom.detail;
      if (!post) return;
      // basic guard: don't add blocked authors
      if (blockedUserIds.includes(post.authorId ?? '')) return;
      if (seenIdsRef.current.has(post.id)) return;

      seenIdsRef.current.add(post.id);
      setPosts((prev) => [post, ...prev]);
    }
    window.addEventListener('exire:post-created', handleNewPost as EventListener);
    return () => window.removeEventListener('exire:post-created', handleNewPost as EventListener);
  }, [blockedUserIds]);

  // Infinite scroll trigger
  useEffect(() => {
    if (isLoadMoreVisible && hasMore && !isLoadingMore) {
      // Fire & forget; loadMorePosts handles its own pending state via transition
      loadMorePosts();
    }
  }, [isLoadMoreVisible, hasMore, isLoadingMore, loadMorePosts]);

  const handleUpdatePost = useCallback((updated: Post) => {
    setPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  }, []);

  const handleDeletePost = useCallback((postId: string) => {
    seenIdsRef.current.delete(postId);
    setPosts((prev) => prev.filter((p) => p.id !== postId));
  }, []);

  // Empty state
  if (posts.length === 0 && !hasMore) {
    return (
      <div className="text-center py-12">
        <p className="text-xl text-muted-foreground">Be the first one to share something!</p>
      </div>
    );
  }

  return (
    <div className="pt-2 pb-8">
      {posts.map((post) => (
        <FeedItem
          key={post.id}
          post={post}
          onUpdatePostInFeed={handleUpdatePost}
          onDeletePostInFeed={handleDeletePost}
        />
      ))}

      {hasMore && (
        <div ref={loadMoreRef} className="flex justify-center py-6">
          {isLoadingMore ? (
            <Loader2 className="size-8 animate-spin text-primary" />
          ) : (
            <Button onClick={loadMorePosts} variant="outline">
              Load More
            </Button>
          )}
        </div>
      )}

      {!hasMore && posts.length > 0 && (
        <div className="text-center text-muted-foreground py-6">
          <p>You&aposve reached the end of the line!</p>
        </div>
      )}
    </div>
  );
}
