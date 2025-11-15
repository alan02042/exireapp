// src/components/walls/CategoryWall.tsx
'use client';

import { useRef, useState, useEffect } from 'react';
import { getPostsByTag } from '@/services/post-service';
import type { Post } from '@/types/post';
import { FeedItem } from '@/components/feed/FeedItem';
import { Loader2, Info } from 'lucide-react';
import { CreatePostForm } from '@/components/feed/CreatePostForm';
import { Card } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/lib/auth';
import { formatCategoryName } from '@/lib/format';
import { WallFollowButton } from '@/components/walls/WallFollowButton';

interface CategoryWallProps {
  categoryName: string; // pretty/display name
  slug: string;         // canonical tag/slug used for queries
}

export function CategoryWall({ categoryName, slug }: CategoryWallProps) {
  const [posts, setPosts] = useState<Post[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [filterByCity, setFilterByCity] = useState(false);
  const postFormRef = useRef<HTMLDivElement | null>(null);
  const { currentUser } = useAuth();

  const userCity = currentUser?.city || '';
  const userState = currentUser?.state || '';

  useEffect(() => {
    let cancelled = false;

    async function loadAndFilterPosts() {
      setIsLoading(true);
      try {
        // ✅ use slug for data, not the display name
        const taggedPosts = await getPostsByTag(slug);
        let finalPosts = taggedPosts || [];

        if (filterByCity && userCity) {
          finalPosts = finalPosts.filter((post) =>
            post.location?.toLowerCase().includes(userCity.toLowerCase())
          );
        } else if (userState) {
          finalPosts = finalPosts.filter((post) =>
            post.location?.toLowerCase().includes(userState.toLowerCase())
          );
        }

        if (!cancelled) setPosts(finalPosts);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    loadAndFilterPosts();
    return () => {
      cancelled = true;
    };
  }, [slug, filterByCity, userCity, userState]); // ✅ depend on slug

  const handleUpdatePost = (updatedPost: Post) => {
    setPosts((prev) => prev.map((p) => (p.id === updatedPost.id ? updatedPost : p)));
  };

  const handleDeletePost = (postId: string) => {
    setPosts((prev) => prev.filter((p) => p.id !== postId));
  };

  const displayCategoryName = formatCategoryName(categoryName);

  return (
    <div className="container mx-auto px-4 pt-3 sm:pt-8 pb-8">
      <div className="max-w-2xl mx-auto space-y-4 sm:space-y-8">
        {/* Title + Follow */}
        <div className="text-center md:text-left">
          <div className="md:flex md:items-center md:justify-between md:gap-4">
            <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold font-headline capitalize">
              {displayCategoryName}
            </h1>

            {/* ✅ follow should use slug */}
            <div className="mt-2 md:mt-0 flex justify-center md:justify-end">
              <WallFollowButton wallSlug={slug} />
            </div>
          </div>
        </div>

        {/* Desktop composer (mobile composer is in /walls/[category]/layout.tsx) */}
        {currentUser && (
          <div ref={postFormRef} id="create-post-form" className="hidden sm:block">
            <Card className="shadow-lg rounded-xl overflow-hidden">
              <CreatePostForm
                currentUser={currentUser}
                associatedWall={slug}      // ✅ use slug
                defaultTags={[slug]}       // ✅ keep tag canonical
                variant="card"
              />
            </Card>
          </div>
        )}

        {/* Filter row */}
        {(userCity || userState) && (
          <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
            {userCity ? (
              <>
                <Switch id="city-filter" checked={filterByCity} onCheckedChange={setFilterByCity} />
                <Label htmlFor="city-filter" className="flex items-center gap-1 cursor-pointer">
                  <Info className="w-3 h-3 text-primary shrink-0" />
                  <span>
                    Showing posts in{' '}
                    <span className="font-medium text-foreground">
                      {filterByCity ? userCity : userState || 'your area'}
                    </span>
                    .
                  </span>
                </Label>
              </>
            ) : (
              <span className="flex items-center gap-1">
                <Info className="w-3 h-3 text-primary shrink-0" />
                Showing posts in{' '}
                <span className="font-medium text-foreground">{userState || 'your area'}</span>.
              </span>
            )}
          </div>
        )}

        {/* Feed results */}
        {isLoading ? (
          <div className="flex justify-center items-center py-10">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
            <p className="ml-3">Loading posts...</p>
          </div>
        ) : posts.length > 0 ? (
          <div className="space-y-6">
            {posts.map((post) => (
              <FeedItem
                key={post.id}
                post={post}
                onUpdatePostInFeed={handleUpdatePost}
                onDeletePostInFeed={handleDeletePost}
              />
            ))}
          </div>
        ) : (
          <div className="text-center py-12 text-muted-foreground space-y-4">
            <p className="text-xl">Be the first one to post something in this wall!</p>
          </div>
        )}
      </div>
    </div>
  );
}
