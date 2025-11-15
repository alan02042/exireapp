// src/components/feed/PostModalRouter.tsx
'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import { useSearchParams, useRouter } from 'next/navigation';
import { getFirestore, doc, getDoc } from 'firebase/firestore';
import { app } from '@/lib/firebase';
import type { Post } from '@/types/post';

// Use your existing modal (props: { post, isOpen, onOpenChange })
const PostDetailModal = dynamic(
  () => import('./PostDetailModal').then(m => m.PostDetailModal),
  { ssr: false }
);

export function PostModalRouter() {
  const params = useSearchParams();
  const router = useRouter();
  const postId = params.get('post');

  const [post, setPost] = React.useState<Post | null>(null);
  const [loading, setLoading] = React.useState(false);

  // Load post when ?post= is present
  React.useEffect(() => {
    let cancelled = false;

    async function run() {
      if (!postId) {
        setPost(null);
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const db = getFirestore(app);
        const snap = await getDoc(doc(db, 'posts', postId));
        if (!cancelled) {
          if (snap.exists()) {
            setPost({ id: snap.id, ...(snap.data() as any) } as Post);
          } else {
            // Not found → clear query
            router.replace('/feed', { scroll: false });
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    run();
    return () => { cancelled = true; };
  }, [postId, router]);

  const handleClose = React.useCallback(() => {
    router.replace('/feed', { scroll: false });
  }, [router]);

  // Don’t render the modal until we have the post (keeps your current modal API)
  if (!postId || !post) return null;

  return (
    <PostDetailModal
      post={post}
      isOpen={true}
      onOpenChange={(open) => { if (!open) handleClose(); }}
    />
  );
}
