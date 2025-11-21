// src/components/profile/ImageGrid.tsx
'use client';

import { useState } from 'react';
import Image from 'next/image';
import { CameraOff } from 'lucide-react';
import { getOptimizedImageUrl } from '@/lib/image-utils';
import type { Post } from '@/types/post';
import { ImageLightbox } from '../ui/ImageLightbox';

interface ImageGridProps {
  posts: Post[];
}

export function ImageGrid({ posts }: ImageGridProps) {
  const [lightboxImageUrl, setLightboxImageUrl] = useState<string | null>(null);

  if (!posts || posts.length === 0) {
    return (
      <div className="text-center py-10 text-muted-foreground">
        <CameraOff className="mx-auto size-12 mb-4" />
        <p>No photos yet</p>
      </div>
    );
  }

  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 gap-1">
      {posts.map(post => {
  const imageUrl = post.imageUrl;
  if (!imageUrl) return null;

  return (
    <div
      key={post.id}
      className="aspect-square relative group bg-muted overflow-hidden cursor-pointer"
      role="button"
      tabIndex={0}
      onClick={() => setLightboxImageUrl(imageUrl)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          setLightboxImageUrl(imageUrl);
        }
      }}
    >
      <Image
        src={getOptimizedImageUrl(imageUrl, '400x400')}
        alt="Post preview"
        fill
        sizes="(max-width: 640px) 50vw, (max-width: 768px) 33vw, (max-width: 1024px) 33vw, 25vw"
        className="object-cover transition-transform duration-300 ease-in-out group-hover:scale-105"
      />
    </div>
  );
})}

      </div>

      {lightboxImageUrl && (
        <ImageLightbox
          imageUrl={lightboxImageUrl}
          onClose={() => setLightboxImageUrl(null)}
        />
      )}
    </>
  );
}
