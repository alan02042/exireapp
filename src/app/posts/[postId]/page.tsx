// src/app/posts/[postId]/page.tsx
import { cookies } from 'next/headers';
import { redirect, notFound } from 'next/navigation';
import AppLayout from '@/components/layout/AppLayout';
import PostStandalone from '@/components/feed/PostStandalone';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { getUserProfile } from '@/services/user-service';
import { getPostById } from '@/services/post-service';
import type { CommentDoc } from '@/types/comment';
import { toSerializable } from '@/lib/serialize';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const safeString = (v?: string | null) => (typeof v === 'string' ? v : '');
const normalizeHandle = (h?: string | null) => safeString(h).replace(/^@+/, '').trim();

function toMillis(t: any): number {
  try {
    if (t?.toDate) return t.toDate().getTime();
    if (typeof t === 'string' || typeof t === 'number') return new Date(t).getTime();
    if (typeof t?._seconds === 'number') return t._seconds * 1000 + Math.floor((t._nanoseconds ?? 0) / 1e6);
    if (typeof t?.seconds === 'number') return t.seconds * 1000 + Math.floor((t.nanoseconds ?? 0) / 1e6);
  } catch {}
  return 0;
}

// Fetch accurate top-level comments + reply counts from nested subcollection
async function fetchInitialTopLevelComments(postId: string): Promise<CommentDoc[]> {
  const postRef = adminDb.collection('posts').doc(postId);

  // Load top-level comments (parentId == null, deleted == false)
  const snap = await postRef
    .collection('comments')
    .where('parentId', '==', null)
    .where('deleted', '==', false)
    .get();

  // For each parent, compute an accurate replyCount (deleted == false)
  const rows = await Promise.all(
    snap.docs.map(async (d) => {
      const data: any = d.data();

      // Count replies; try fast COUNT aggregation, fallback to regular get().size
      let replyCount = 0;
      try {
        // @ts-ignore — count() is available on recent admin SDKs
        const agg = await postRef
          .collection('comments')
          .where('parentId', '==', d.id)
          .where('deleted', '==', false)
          .count()
          .get();
        // @ts-ignore
        replyCount = Number(agg.data().count || 0);
      } catch {
        const rs = await postRef
          .collection('comments')
          .where('parentId', '==', d.id)
          .where('deleted', '==', false)
          .get();
        replyCount = rs.size;
      }

      const a = data.author ?? data.user ?? {};
      const uid = a?.uid ?? data.authorId ?? data.userId ?? '';

      const comment: CommentDoc = {
        id: d.id,
        postId,
        authorId: String(data.authorId ?? data.userId ?? uid ?? ''),
        author: {
          uid: String(uid || ''),
          name: safeString(a.name) || 'Anonymous',
          handle: normalizeHandle(a.handle),
          avatarUrl: a.avatarUrl ?? a.photoURL ?? null,
          photoURL: a.photoURL ?? null,
        },
        text: safeString(data.text),
        parentId: null,
        replyToUserId: null,
        // keep both (legacy tolerant)
        timestamp: data.timestamp ?? data.createdAt ?? null,
        createdAt: data.createdAt ?? data.timestamp ?? null,
        likesCount:
          (typeof data.likesCount === 'number' ? data.likesCount : data.likeCount) ?? 0,
      
        // ✅ satisfy CommentDoc type
        replyCount,            // existing field
        repliesCount: replyCount, // add this if your type requires it
        depth: 0,                 // top-level comments are depth 0
        deleted: Boolean(data.deleted),
      };
      return comment;
    })
  );

  // Sort ASC by createdAt/timestamp to match client/server expectations
  rows.sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
  return rows;
}

export default async function PostPage({ params }: { params: { postId: string } }) {
  const session = cookies().get('session')?.value;
  if (!session || !adminAuth) redirect('/auth/login');

  let uid = '';
  let emailVerified = false;
  try {
    const claims = await adminAuth.verifySessionCookie(session, true);
    uid = claims.uid;
    emailVerified = !!claims.email_verified;
  } catch {
    redirect('/auth/login');
  }

  const profile = await getUserProfile(uid);
  if (!profile) redirect('/auth/create-profile');
  if (!emailVerified) redirect('/auth/verify-email');

  // Ensure id is present on the object we pass down
  if (!('id' in profile)) {
    (profile as any).id = uid;
  }

  const post = await getPostById(params.postId);
  if (!post) notFound();

  // ✅ Accurate SSR: nested comments + accurate replyCount
  const initialComments = await fetchInitialTopLevelComments(post.id);

  // 🔒 Serialize server-fetched objects before passing to Client components
  const safePost = toSerializable(post);
  const safeInitialComments = toSerializable(initialComments);

  return (
    <AppLayout currentUserCountry={profile.country || ''}>
      <PostStandalone post={safePost} initialComments={safeInitialComments} />
    </AppLayout>
  );
}
