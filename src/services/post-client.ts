// src/services/post-client.ts
import { getAuth } from 'firebase/auth';
import '@/lib/firebase';

export async function toggleLikeOnPost(
  postId: string
): Promise<{ liked: boolean; likeCount: number }> {
  const idToken = await getAuth().currentUser?.getIdToken();
  if (!idToken) throw new Error('Not signed in');

  const res = await fetch(`/api/posts/${postId}/like`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}` },
  });

  if (!res.ok) throw new Error(`Failed to like post (${res.status})`);

  const json = await res.json();
  const likeCount =
    typeof json.likeCount === 'number'
      ? json.likeCount
      : typeof json.likes === 'number'
      ? json.likes
      : 0;

  return { liked: !!json.liked, likeCount };
}
