// src/services/post-service.ts
'use server';

import { createNotification } from '@/services/notification-service';
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import type { Post, PostDoc } from '@/types/post';
import type { UserProfile } from '@/types/user';
import { FieldValue } from 'firebase-admin/firestore';

const COMMENTS_COLLECTION = 'comments'; // legacy top-level comments (see deprecations below)
const USERS_COLLECTION = 'users';
const POSTS_COLLECTION = 'posts';
const PAGE_SIZE = 5;

/* ----------------------------- helpers ---------------------------------- */

function normalizeTags(input?: string[]): string[] {
  if (!Array.isArray(input)) return [];
  const cleaned = input
    .map((t) => (typeof t === 'string' ? t.trim().toLowerCase() : ''))
    .filter(Boolean);
  return Array.from(new Set(cleaned));
}

function normalizeSlug(raw?: string | null): string | null {
  if (!raw) return null;
  const s = decodeURIComponent(String(raw)).trim().toLowerCase();
  return s || null;
}

function assertContent(content: string) {
  const trimmed = content.trim();
  if (!trimmed) throw new Error('Post content cannot be empty.');
  if (trimmed.length > 1000) throw new Error('Post content cannot exceed 1000 characters.');
  return trimmed;
}

function asDateOrNull(x: any): Date | null {
  if (typeof x?.toDate === 'function') return x.toDate();
  if (x instanceof Date) return x;
  return x ? new Date(x) : null;
}

const safeString = (v?: string | null) => (typeof v === 'string' ? v : '');
const normalizeHandle = (h?: string | null) => safeString(h).replace(/^@+/, '').trim();

function pickMinimalAuthor(u: Partial<UserProfile> & { uid?: string }): PostDoc['author'] {
  return {
    uid: u.uid ?? '',
    name: safeString(u.name),
    handle: normalizeHandle(u.handle),
    avatarUrl: u.avatarUrl ?? u.photoURL ?? null,
    photoURL: u.photoURL ?? null,
  };
}

/** Prefer any dedicated thumb field, else fall back to imageUrl (safe default) */
function deriveThumbUrl(data: any): string | null {
  const explicit =
    data?.imageThumbUrl ??
    data?.thumbUrl ??
    data?.thumbnailUrl ??
    null;

  const main = data?.imageUrl ?? null;
  return typeof explicit === 'string' && explicit
    ? explicit
    : typeof main === 'string'
    ? main
    : null;
}

/* ----------------------------- create ----------------------------------- */

export type CreatePostArgs = {
  content: string;
  tags?: string[];
  imageUrl?: string | null;
  location?: string | null;
  wallSlug?: string | null;

  // ID-first flat fields
  authorId?: string;
  authorName?: string | null;
  authorHandle?: string | null;
  authorAvatarUrl?: string | null;

  // Optional nested author for back-compat
  author?: {
    uid: string;
    name?: string | null;
    handle?: string | null;
    avatarUrl?: string | null;
  };
};

export async function createPost(
  args: CreatePostArgs
): Promise<{ success: boolean; id?: string; error?: string }> {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    // 🔧 normalize authorId to support both the flat and nested shapes
    const authorId = args.authorId ?? args.author?.uid;
    if (!authorId) {
      return { success: false, error: 'authorId (or author.uid) is required.' };
    }

    const {
      content,
      tags = [],
      imageUrl = null,
      location = null,
      wallSlug = null,
    } = args;

    const cleanContent = assertContent(content);
    const cleanTags = normalizeTags(tags);
    const cleanWallSlug = normalizeSlug(wallSlug);

    // Fetch user to denormalize author snapshot
    const userSnap = await adminDb.collection(USERS_COLLECTION).doc(authorId).get();
    if (!userSnap.exists) {
      return { success: false, error: 'Author profile not found.' };
    }
    const user = userSnap.data() as UserProfile;

    const doc: PostDoc = {
      authorId,
      author: pickMinimalAuthor({ ...user, uid: authorId }),
      content: cleanContent,
      imageUrl,
      videoUrl: null,
      linkUrl: null,
      location,
      tags: cleanTags,
      wallSlug: cleanWallSlug,
      createdAt: FieldValue.serverTimestamp() as any,
      updatedAt: FieldValue.serverTimestamp() as any,
      likesCount: 0,
      commentsCount: 0,
    };

    const ref = await adminDb.collection(POSTS_COLLECTION).add(doc as any);
    return { success: true, id: ref.id };
  } catch (error) {
    console.error('Error creating post:', error);
    return { success: false, error: (error as Error)?.message || 'Failed to create post.' };
  }
}

/* ----------------------------- update ----------------------------------- */

export type UpdatePostPayload = Partial<Pick<PostDoc, 'content' | 'imageUrl' | 'location'>>;

export async function updatePost(
  postId: string,
  requesterId: string,
  update: string | UpdatePostPayload
): Promise<void> {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    const ref = adminDb.collection(POSTS_COLLECTION).doc(postId);
    const snap = await ref.get();
    if (!snap.exists) throw new Error('Post not found.');

    const postData = snap.data() as Partial<PostDoc> & { userId?: string };
    const ownerId =
      postData.authorId ??
      postData.author?.uid ??
      postData.userId ?? // legacy fallback
      null;

    if (!ownerId || ownerId !== requesterId) throw new Error('You can only edit your own posts.');

    let payload: FirebaseFirestore.UpdateData<PostDoc> = {} as any;
    if (typeof update === 'string') {
      payload = { content: assertContent(update) } as any;
    } else {
      const next: FirebaseFirestore.UpdateData<PostDoc> = {} as any;
      if (update.content !== undefined) next.content = assertContent(update.content) as any;
      if (update.imageUrl !== undefined) next.imageUrl = update.imageUrl ?? null;
      if (update.location !== undefined) next.location = update.location ?? null;
      payload = next;
    }
    if (Object.keys(payload).length === 0) throw new Error('No valid fields to update.');

    await ref.update({
      ...payload,
      updatedAt: FieldValue.serverTimestamp(),
    } as any);
  } catch (error) {
    console.error('Error updating post:', error);
    throw new Error((error as Error)?.message || 'Failed to update post.');
  }
}

/* ----------------------------- delete ----------------------------------- */

export async function deletePost(postId: string, requesterId: string): Promise<void> {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  const ref = adminDb.collection(POSTS_COLLECTION).doc(postId);
  const snap = await ref.get();
  if (!snap.exists) throw new Error('Post not found.');
  const post = snap.data() as Partial<PostDoc> & { userId?: string };
  const ownerId = post.authorId ?? post.author?.uid ?? post.userId ?? null;
  if (!ownerId || ownerId !== requesterId) throw new Error('You can only delete your own posts.');
  await ref.delete();
  // Optional legacy cascade:
  // const comments = await adminDb.collection(COMMENTS_COLLECTION).where('postId', '==', postId).get();
  // const batch = adminDb.batch();
  // comments.docs.forEach((d) => batch.delete(d.ref));
  // await batch.commit();
}

/* ----------------------------- comments (legacy helpers) ----------------- */
/**
 * @deprecated New UI should use:
 *   - API:  /api/posts/[postId]/comments
 *   - Client: comment-service.ts (createComment / fetchCommentsForPost)
 *
 * This legacy helper writes to a top-level "comments" collection.
 * Kept temporarily so older screens don’t break.
 */
export async function addComment(
  postId: string,
  { userId, text }: { userId: string; text: string }
): Promise<string> {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    const trimmed = text.trim();
    if (!trimmed) throw new Error('Comment text cannot be empty.');
    if (trimmed.length > 1000) throw new Error('Comment is too long.');

    // Load post + author
    const postRef = adminDb.collection(POSTS_COLLECTION).doc(postId);
    const postSnap = await postRef.get();
    if (!postSnap.exists) throw new Error('Post not found.');

    const post = postSnap.data() as Partial<PostDoc> & {
      authorId?: string;
      author?: { uid?: string };
    };
    const authorId: string | undefined = post.authorId ?? post.author?.uid;

    // Load user profile for denormalized author fields in the legacy comment doc
    const userSnap = await adminDb.collection(USERS_COLLECTION).doc(userId).get();
    if (!userSnap.exists) throw new Error('User not found.');

    const user = userSnap.data() as UserProfile;

    const commentDoc = {
      postId,
      userId, // legacy field name in this collection
      text: trimmed,
      createdAt: FieldValue.serverTimestamp(),
      user: {
        uid: user.uid,
        name: user.name ?? null,
        avatarUrl: user.avatarUrl ?? user.photoURL ?? null,
        photoURL: user.photoURL ?? null,
      },
    };
    const { id } = await adminDb.collection(COMMENTS_COLLECTION).add(commentDoc);

    // 2) Increment commentsCount on the post
    await postRef.update({
      commentsCount: FieldValue.increment(1),
      updatedAt: FieldValue.serverTimestamp(),
    });

    // 3) Notify post author (if different user)
    if (authorId && authorId !== userId) {
      await createNotification({
        recipientId: authorId,
        type: 'comment',
        postId,
        actorId: userId,
        // keep legacy fallbacks for createNotification signature
        actorName: user.name ?? null,
        actorAvatarUrl: user.avatarUrl ?? user.photoURL ?? null,
        title: 'New comment on your post',
        body: trimmed.length > 120 ? trimmed.slice(0, 117) + '…' : trimmed,
        commentId: id,
      }).catch((e) => console.warn('[notify] comment create failed', e));
    }

    return id;
  } catch (error) {
    console.error('Error creating comment:', error);
    throw error instanceof Error ? error : new Error('Failed to post comment.');
  }
}

/**
 * @deprecated New UI should use:
 *   - API:  /api/posts/[postId]/comments
 *   - Client: comment-service.ts (fetchCommentsForPost)
 */
export async function getCommentsForPost(postId: string): Promise<any[]> {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    const snap = await adminDb
      .collection(COMMENTS_COLLECTION)
      .where('postId', '==', postId)
      .where('deleted', '==', false)
      .orderBy('createdAt', 'desc')
      .get();

    return snap.docs.map((doc) => {
      const d: any = doc.data();
      const createdAt = asDateOrNull(d.createdAt) ?? new Date();
      return {
        id: doc.id,
        userId: d.userId,
        user: d.user,
        text: d.text,
        createdAt,
        timestamp: createdAt,
      };
    });
  } catch (error) {
    console.error('Error fetching comments:', error);
    throw new Error('Failed to fetch comments.');
  }
}

/* ----------------------------- likes ------------------------------------ */
/**
 * Server helper for liking a post.
 * Note: your API route /api/posts/[postId]/like now uses this model too.
 */
export async function toggleLikeOnPost(
  postId: string,
  actorId: string
): Promise<{ viewerHasLiked: boolean; likesCount: number }> {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  const postRef = adminDb.collection(POSTS_COLLECTION).doc(postId);
  const likeRef = postRef.collection('likes').doc(actorId);

  return await adminDb.runTransaction(async (tx) => {
    const [snap, likeSnap] = await Promise.all([tx.get(postRef), tx.get(likeRef)]);
    if (!snap.exists) throw new Error('Post not found');

    const post = snap.data() as any;
    const ownerId: string | null =
      post?.authorId ?? post?.author?.uid ?? post?.userId ?? null; // legacy fallback
    const currentlyLiked = likeSnap.exists;

    // Normalize existing count from any legacy field names
    const base =
      (post as any).likesCount ??
      (post as any).likeCount ??
      (post as any).likes ??
      0;

    let viewerHasLiked = false;
    let nextCount = base;

    if (currentlyLiked) {
      // unlike
      viewerHasLiked = false;
      nextCount = Math.max(0, base - 1);
      tx.delete(likeRef);
      tx.update(postRef, {
        likesCount: FieldValue.increment(-1),
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else {
      // like
      viewerHasLiked = true;
      nextCount = base + 1;
      tx.set(likeRef, { uid: actorId, createdAt: FieldValue.serverTimestamp() });
      tx.update(postRef, {
        likesCount: FieldValue.increment(1),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    // notify on like (skip self)
    if (viewerHasLiked && ownerId && ownerId !== actorId) {
      try {
        const u = await adminDb.collection(USERS_COLLECTION).doc(actorId).get();
        const ud = (u.exists ? (u.data() as any) : null) || {};
        createNotification({
          recipientId: ownerId,
          type: 'post_like',
          postId,
          actorId,
          actorName: ud?.name ?? null,
          actorAvatarUrl: ud?.avatarUrl ?? ud?.photoURL ?? null,
          title: 'New like on your post',
          commentId: null,
        }).catch((e) => console.warn('[notify] post_like failed', e));
      } catch {
        /* non-fatal */
      }
    }

    return { viewerHasLiked, likesCount: nextCount };
  });
}

/* ----------------------------- queries ---------------------------------- */

function mapPost(
  doc: FirebaseFirestore.QueryDocumentSnapshot | FirebaseFirestore.DocumentSnapshot
): Post {
  const data: any = doc.data();
  const likesCount =
    (data?.likesCount ?? data?.likeCount ?? data?.likes ?? 0) as number;

  // Single source of truth for author UID (with legacy fallback)
  const authorId = data.authorId ?? data.author?.uid ?? data.userId ?? '';

  return {
    id: doc.id,
    authorId,
    author: {
      uid: authorId,
      name: safeString(data.author?.name), // string (never null)
      handle: normalizeHandle(data.author?.handle), // strip leading "@"
      avatarUrl: data.author?.avatarUrl ?? data.author?.photoURL ?? null,
      photoURL: data.author?.photoURL ?? null,
    },
    content: data.content,
    imageUrl: data.imageUrl ?? null,
    videoUrl: data.videoUrl ?? null,
    linkUrl: data.linkUrl ?? null,
    location: data.location ?? null,
    createdAt: asDateOrNull(data.createdAt) ?? new Date(0),
    updatedAt: asDateOrNull(data.updatedAt),
    likesCount,
    commentsCount: data.commentsCount ?? 0,
    tags: data.tags ?? [],
    wallSlug: data.wallSlug ?? null,
    comments: data.comments ?? [],
  } as Post;
}

export async function getUserPosts(authorId: string): Promise<Post[]> {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    const q1 = adminDb
      .collection(POSTS_COLLECTION)
      .where('authorId', '==', authorId)
      .orderBy('createdAt', 'desc')
      .limit(50);

    const snap1 = await q1.get();
    const docs = snap1.docs;
    return docs.map(mapPost);
  } catch (error: any) {
    console.error('Error fetching user posts:', error);
    throw new Error(`Failed to fetch user posts. Details: ${error.message}`);
  }
}

export async function fetchPostsWithPagination(
  blockedUserIds: string[],
  lastVisibleId: string | null
): Promise<{ posts: Post[]; lastVisibleId: string | null }> {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    let q = adminDb
      .collection(POSTS_COLLECTION)
      .orderBy('createdAt', 'desc')
      .limit(PAGE_SIZE);

    if (lastVisibleId) {
      const lastDoc = await adminDb.collection(POSTS_COLLECTION).doc(lastVisibleId).get();
      if (lastDoc.exists) q = q.startAfter(lastDoc);
    }

    const snapshot = await q.get();

    let posts: Post[] = snapshot.docs.map(mapPost);

    if (blockedUserIds.length > 0) {
      posts = posts.filter((p) => !blockedUserIds.includes(p.authorId));
    }

    const newLast = snapshot.docs.length ? snapshot.docs[snapshot.docs.length - 1].id : null;
    return { posts, lastVisibleId: newLast };
  } catch (error) {
    console.error('🔥 Error fetching posts with pagination:', error);
    throw new Error('Failed to fetch posts');
  }
}

export async function getPostsByTag(tag: string): Promise<Post[]> {
  try {
    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    const needle = tag.trim().toLowerCase();
    if (!needle) return [];
    const snap = await adminDb
      .collection(POSTS_COLLECTION)
      .where('tags', 'array-contains', needle)
      .orderBy('createdAt', 'desc')
      .limit(20)
      .get();

    return snap.docs.map(mapPost);
  } catch (error) {
    console.error('Error fetching posts by tag:', error);
    return [];
  }
}

export async function getPostById(postId: string): Promise<Post | null> {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  const snap = await adminDb.collection(POSTS_COLLECTION).doc(postId).get();
  if (!snap.exists) return null;
  return mapPost(snap);
}

/* ----------------------------- memories --------------------------------- */

/**
 * Return up to `limit` memory tiles for a profile (3×3 grid).
 * Each tile: { id, thumb }
 * - Prefers a dedicated thumbnail field if present; falls back to imageUrl.
 * - Uses a single recent-query and filters to posts that actually have an image.
 */
export async function getProfileMemories(
  userId: string,
  limit = 9
): Promise<{ id: string; thumb: string }[]> {
  if (!userId) return [];

  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  // Fetch recent authored posts and filter to those with an image.
  // We over-fetch a bit (up to 60) to ensure we can fill the grid even if many posts are text-only.
  const snap = await adminDb
    .collection(POSTS_COLLECTION)
    .where('authorId', '==', userId)
    .orderBy('createdAt', 'desc')
    .limit(Math.max(9, Math.min(60, limit * 4)))
    .get();

  const items: { id: string; thumb: string }[] = [];
  for (const doc of snap.docs) {
    const data = doc.data();
    const thumb = deriveThumbUrl(data);
    if (thumb) items.push({ id: doc.id, thumb });
    if (items.length >= limit) break;
  }

  return items;
}

/**
 * Optional helper: total count of "memories" (posts with an image) for a user.
 * Tries an aggregation count on a range query (imageUrl >= ' ') to select non-null/non-empty strings.
 * Falls back to a capped scan if aggregation is unavailable.
 */
export async function getProfileMemoriesCount(userId: string): Promise<number> {
  if (!userId) return 0;

  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  try {
    // Prefer server-side aggregation if supported.
    // NOTE: This requires an index on (authorId, imageUrl) for the range filter.
    // We use ' >= " " ' (space) to capture non-empty string values.
    // If your data uses strictly null-or-string for imageUrl, this works well.
    // @ts-ignore - count() is available on recent Admin SDKs.
    const agg = await adminDb
      .collection(POSTS_COLLECTION)
      .where('authorId', '==', userId)
      .where('imageUrl', '>=', ' ') // non-empty strings
      .count()
      .get();

    // @ts-ignore - follow the aggregation response shape
    const total = (agg.data?.().count ?? agg.data?.count ?? 0) as number;
    return typeof total === 'number' ? total : 0;
  } catch (err) {
    // Fallback: capped scan (up to 100) then filter
    try {
      const snap = await adminDb
        .collection(POSTS_COLLECTION)
        .where('authorId', '==', userId)
        .orderBy('createdAt', 'desc')
        .limit(100)
        .get();
      let count = 0;
      for (const d of snap.docs) {
        const data = d.data();
        const thumb = deriveThumbUrl(data);
        if (thumb) count += 1;
      }
      return count;
    } catch {
      return 0;
    }
  }
}
