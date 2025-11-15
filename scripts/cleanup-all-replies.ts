/**
 * App-wide cleanup:
 *  - Hard-delete legacy replies with deleted:true
 *  - Recompute replyCount per parent (nested preferred, else legacy)
 *  - Recompute post.commentsCount (top-level, not deleted)
 *
 * Usage:
 *   npx tsx scripts/cleanup-all-replies.ts
 *   npx tsx scripts/cleanup-all-replies.ts --post <postId>
 *   npx tsx scripts/cleanup-all-replies.ts --dry
 */

import { getFirebaseAdmin } from '@/lib/firebase-admin';
import { FieldPath } from 'firebase-admin/firestore';
import type {
  Firestore,
  CollectionReference,
  DocumentData,
  DocumentSnapshot,
  Query,
  QueryDocumentSnapshot,
  QuerySnapshot,
} from 'firebase-admin/firestore';

const POSTS = 'posts';
const SUB = 'comments';
const LEGACY = 'comments';
const PAGE = 800;

const flag = (n: string) => process.argv.includes(`--${n}`);
const val = (n: string) => {
  const i = process.argv.indexOf(`--${n}`);
  return i !== -1 && i + 1 < process.argv.length && !process.argv[i + 1].startsWith('--')
    ? process.argv[i + 1]
    : null;
};
const DRY = flag('dry');

async function* pageByDocId<T extends DocumentData>(
  source: CollectionReference<T> | Query<T>,
  pageSize = PAGE
): AsyncGenerator<QueryDocumentSnapshot<T>> {
  let cursor: DocumentSnapshot<T> | null = null;

  for (;;) {
    let q: Query<T> = (source as any).orderBy(FieldPath.documentId());

    // ⬇️ only add startAfter when we actually have a cursor
    if (cursor) q = q.startAfter(cursor);

    q = q.limit(pageSize);

    const snap: QuerySnapshot<T> = await q.get();
    if (snap.empty) break;

    for (const d of snap.docs) yield d;

    cursor = snap.docs[snap.docs.length - 1] ?? null;
    if (snap.size < pageSize) break;
  }
}

type Row = {
  id: string;
  parentId?: string | null;
  deleted?: boolean;
  postId?: string | null;
  replyCount?: number;
};

async function fetchNested(db: Firestore, postId: string): Promise<Row[]> {
  const col = db
    .collection(POSTS)
    .doc(postId)
    .collection(SUB) as CollectionReference<DocumentData>;

  const out: Row[] = [];
  for await (const d of pageByDocId(col)) {
    const x = d.data() as any;
    out.push({
      id: d.id,
      parentId: x?.parentId ?? null,
      deleted: !!x?.deleted,
      replyCount: x?.replyCount,
    });
  }
  return out;
}

async function fetchLegacyForPost(db: Firestore, postId: string): Promise<Row[]> {
  // Equality on postId + orderBy(documentId()) allows paging without extra composite index
  const base = db
    .collection(LEGACY)
    .where('postId', '==', postId) as unknown as Query<DocumentData>;

  const out: Row[] = [];
  for await (const d of pageByDocId(base)) {
    const x = d.data() as any;
    out.push({
      id: d.id,
      parentId: x?.parentId ?? null,
      deleted: !!x?.deleted,
      postId: x?.postId ?? null,
      replyCount: x?.replyCount,
    });
  }
  return out;
}

async function hardDeleteLegacySoftDeleted(
  db: Firestore,
  postId: string,
  parentId: string | null
) {
  // Only remove children (replies) with deleted:true in legacy
  let removed = 0;
  const base = db
    .collection(LEGACY)
    .where('postId', '==', postId)
    .where('deleted', '==', true) as unknown as Query<DocumentData>;

  // If parentId given, further filter on it
  const query = parentId
    ? (base.where('parentId', '==', parentId) as unknown as Query<DocumentData>)
    : base;

  const batch = db.batch();
  for await (const d of pageByDocId(query)) {
    if (!DRY) batch.delete(d.ref);
    removed++;
    // commit in chunks
    if (removed % 450 === 0 && !DRY) await batch.commit();
  }
  if (!DRY && removed % 450 !== 0) await batch.commit();
  return removed;
}

async function backfillOnePost(db: Firestore, postId: string) {
  const postRef = db.collection(POSTS).doc(postId);

  // 1) Load nested + legacy
  const [nested, legacy] = await Promise.all([
    fetchNested(db, postId),
    fetchLegacyForPost(db, postId),
  ]);
  const all: Row[] = [...nested, ...legacy];

  // 2) Hard-delete legacy soft-deleted replies (children only)
  //    (A bit conservative: delete *all* legacy deleted:true children under this post.)
  const removedLegacyDeleted = await hardDeleteLegacySoftDeleted(db, postId, null);

  // 3) Recompute counts from live rows
  const parents = all.filter((r) => (r.parentId ?? null) === null);
  const liveChildren = new Map<string, number>();
  for (const r of all) {
    if ((r.parentId ?? null) && r.deleted !== true) {
      const pid = r.parentId as string;
      liveChildren.set(pid, (liveChildren.get(pid) ?? 0) + 1);
    }
  }
  const topLevelLive = parents.filter((p) => p.deleted !== true).length;

  // 4) Write fixes (batch)
  let parentUpdates = 0;
  let postUpdated = false;
  const batch = db.batch();

  for (const p of parents) {
    const should = liveChildren.get(p.id) ?? 0;
    const current = typeof p.replyCount === 'number' ? p.replyCount : 0;
    if (current !== should) {
      const nestedRef = postRef.collection(SUB).doc(p.id);
      const nestedSnap = await nestedRef.get();
      if (nestedSnap.exists) {
        if (!DRY) batch.set(nestedRef, { replyCount: should }, { merge: true });
      } else {
        const legacyRef = db.collection(LEGACY).doc(p.id);
        if (!DRY) batch.set(legacyRef, { replyCount: should }, { merge: true });
      }
      parentUpdates++;
    }
  }

  const postSnap = await postRef.get();
  const postData = postSnap.data() as any;
  const currentTop =
    typeof postData?.commentsCount === 'number' ? postData.commentsCount : 0;

  if (currentTop !== topLevelLive) {
    if (!DRY) batch.set(postRef, { commentsCount: topLevelLive }, { merge: true });
    postUpdated = true;
  }

  if ((parentUpdates || postUpdated) && !DRY) await batch.commit();

  console.log(
    `[cleanup] post=${postId} legacySoftDeletedRemoved=${removedLegacyDeleted} parentsUpdated=${parentUpdates} postUpdated=${postUpdated} topLevel=${topLevelLive}`
  );
}

async function main() {
  // ✅ Lazy-init admin + Firestore
  const admin = getFirebaseAdmin();
  const db = admin.adminDb;

  const one = val('post');
  if (one) {
    await backfillOnePost(db, one);
    return;
  }

  // All posts, paged
  const postsCol = db.collection(POSTS) as CollectionReference<DocumentData>;
  for await (const p of pageByDocId(postsCol)) {
    await backfillOnePost(db, p.id);
  }
  console.log('[cleanup] DONE');
}

main().catch((e) => {
  console.error('[cleanup] failed', e);
  process.exit(1);
});
