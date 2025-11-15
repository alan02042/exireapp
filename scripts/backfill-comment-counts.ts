/**
 * Recount replyCount on parent comments and commentsCount on posts.
 * Usage:
 *   npx tsx scripts/backfill-comment-counts.ts
 *   npx tsx scripts/backfill-comment-counts.ts --post <id>
 *   npx tsx scripts/backfill-comment-counts.ts --legacy
 *   npx tsx scripts/backfill-comment-counts.ts --post <id> --legacy
 */

import { getFirebaseAdmin } from '@/lib/firebase-admin';
// RUNTIME class we need:
import { FieldPath } from 'firebase-admin/firestore';
// TYPE-ONLY imports (no runtime footprint):
import type {
  Firestore,
  DocumentData,
  Query,
  QuerySnapshot,
  QueryDocumentSnapshot,
  DocumentSnapshot,
  CollectionReference,
} from 'firebase-admin/firestore';

type Row = {
  id: string;
  parentId?: string | null;
  deleted?: boolean;
  postId?: string;
  replyCount?: number;
};

const POSTS = 'posts';
const SUB = 'comments';

function argvFlag(name: string) {
  return process.argv.includes(`--${name}`);
}
function argvVal(name: string): string | null {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx === -1 || idx + 1 >= process.argv.length) return null;
  const v = process.argv[idx + 1];
  if (v?.startsWith('--')) return null;
  return v;
}

// Iterate a collection in pages ordered by documentId()
async function* iterateCollectionByName(
  colRef: CollectionReference<DocumentData>,
  pageSize = 800
): AsyncGenerator<QueryDocumentSnapshot<DocumentData>> {
  let cursor: DocumentSnapshot<DocumentData> | null = null;

  for (;;) {
    let query: Query<DocumentData>;
    if (cursor) {
      query = colRef
        .orderBy(FieldPath.documentId())
        .startAfter(cursor)
        .limit(pageSize);
    } else {
      query = colRef.orderBy(FieldPath.documentId()).limit(pageSize);
    }

    const snap: QuerySnapshot<DocumentData> = await query.get();
    if (snap.empty) break;

    for (const d of snap.docs) yield d;

    cursor = snap.docs[snap.docs.length - 1] ?? null;
    if (snap.size < pageSize) break;
  }
}

async function fetchNestedRows(db: Firestore, postId: string): Promise<Row[]> {
  const postRef = db.collection(POSTS).doc(postId);
  const col = postRef.collection(SUB) as CollectionReference<DocumentData>;
  const out: Row[] = [];
  for await (const d of iterateCollectionByName(col)) {
    const data = d.data() as any;
    out.push({
      id: d.id,
      parentId: data?.parentId ?? null,
      deleted: !!data?.deleted,
      replyCount: data?.replyCount,
    });
  }
  return out;
}

async function fetchLegacyRows(db: Firestore, postId: string): Promise<Row[]> {
  const rows: Row[] = [];
  const col = db.collection('comments') as CollectionReference<DocumentData>;
  for await (const d of iterateCollectionByName(col)) {
    const data = d.data() as any;
    if (data?.postId === postId) {
      rows.push({
        id: d.id,
        parentId: data?.parentId ?? null,
        deleted: !!data?.deleted,
        postId: data?.postId,
        replyCount: data?.replyCount,
      });
    }
  }
  return rows;
}

async function backfillOnePost(
  db: Firestore,
  postId: string,
  includeLegacy: boolean
) {
  const postRef = db.collection(POSTS).doc(postId);

  const nested = await fetchNestedRows(db, postId);
  const legacy = includeLegacy ? await fetchLegacyRows(db, postId) : [];
  const all: Row[] = [...nested, ...legacy];

  const parents = all.filter((r) => (r.parentId ?? null) === null);
  const children = all.filter((r) => (r.parentId ?? null) !== null && r.deleted !== true);

  // Count live (not deleted) children per parent
  const liveChildren = new Map<string, number>();
  for (const r of children) {
    const pid = r.parentId as string;
    liveChildren.set(pid, (liveChildren.get(pid) ?? 0) + 1);
  }

  // Desired post-level top-level count (not deleted)
  const topLevelLive = parents.filter((p) => p.deleted !== true).length;

  let parentUpdates = 0;
  const batch = db.batch();

  // Update parents where counts differ; prefer nested path, fallback to legacy
  for (const p of parents) {
    const should = liveChildren.get(p.id) ?? 0;
    const current = typeof p.replyCount === 'number' ? p.replyCount : 0;
    if (current !== should) {
      const nestedRef = postRef.collection(SUB).doc(p.id);
      const nestedSnap = await nestedRef.get();
      if (nestedSnap.exists) {
        batch.set(nestedRef, { replyCount: should }, { merge: true });
      } else {
        const legacyRef = db.collection('comments').doc(p.id);
        batch.set(legacyRef, { replyCount: should }, { merge: true });
      }
      parentUpdates++;
    }
  }

  // Update post.commentsCount if needed
  const postSnap = await postRef.get();
  const postData = postSnap.data() as any;
  const currentTopLevel =
    typeof postData?.commentsCount === 'number' ? postData.commentsCount : 0;
  let postUpdated = false;
  if (currentTopLevel !== topLevelLive) {
    batch.set(postRef, { commentsCount: topLevelLive }, { merge: true });
    postUpdated = true;
  }

  if (parentUpdates || postUpdated) {
    await batch.commit();
  }

  return { parentUpdates, postUpdated, topLevelLive };
}

async function main() {
  // ✅ Lazy init admin inside main
  const admin = getFirebaseAdmin();
  const db = admin.adminDb;

  const single = argvVal('post');
  const includeLegacy = argvFlag('legacy');

  if (single) {
    const r = await backfillOnePost(db, single, includeLegacy);
    console.log(
      `[backfill] post=${single} parentsUpdated=${r.parentUpdates} postUpdated=${r.postUpdated} topLevel=${r.topLevelLive}`
    );
    return;
  }

  const postsSnap = await db.collection(POSTS).select().get();
  let totalParents = 0;
  let totalPostsUpdated = 0;
  for (const p of postsSnap.docs) {
    const id = p.id;
    const r = await backfillOnePost(db, id, includeLegacy);
    if (r.parentUpdates || r.postUpdated) {
      console.log(
        `[backfill] post=${id} parentsUpdated=${r.parentUpdates} postUpdated=${r.postUpdated} topLevel=${r.topLevelLive}`
      );
    }
    totalParents += r.parentUpdates;
    if (r.postUpdated) totalPostsUpdated++;
  }
  console.log(
    `[backfill] DONE parentsUpdated=${totalParents} postsUpdated=${totalPostsUpdated} totalPosts=${postsSnap.size}`
  );
}

main().catch((e) => {
  console.error('[backfill] failed', e);
  process.exit(1);
});
