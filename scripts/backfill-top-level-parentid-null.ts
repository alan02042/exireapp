// scripts/backfill-top-level-parentid-null.ts
import { adminDb } from '@/lib/firebase-admin';

const POSTS = 'posts';
const SUB = 'comments';
const BATCH_SIZE = 400;

/** Page a collection by document id (works without extra indexes). */
async function* pageByDocId(
  col: FirebaseFirestore.CollectionReference,
  pageSize = BATCH_SIZE
): AsyncGenerator<FirebaseFirestore.QueryDocumentSnapshot> {
  let cursor: string | undefined;
  for (;;) {
    const q = cursor
      ? col.orderBy('__name__').startAfter(cursor).limit(pageSize)
      : col.orderBy('__name__').limit(pageSize);
    const snap = await q.get();
    if (snap.empty) break;
    for (const d of snap.docs) yield d;
    cursor = snap.docs[snap.docs.length - 1].id;
    if (snap.size < pageSize) break;
  }
}

async function fixOnePost(postRef: FirebaseFirestore.DocumentReference) {
  const comments = postRef.collection(SUB);
  let patched = 0;

  let batch = adminDb.batch();
  let ops = 0;

  for await (const d of pageByDocId(comments)) {
    const data = d.data() as any;
    // In our model, top-level nested comments should have parentId === null.
    // Older docs may have the field missing entirely.
    if (typeof data.parentId === 'undefined') {
      batch.set(d.ref, { parentId: null }, { merge: true });
      ops++;
      patched++;
    }

    if (ops >= BATCH_SIZE) {
      await batch.commit();
      batch = adminDb.batch();
      ops = 0;
    }
  }

  if (ops > 0) await batch.commit();
  return patched;
}

async function main() {
  let totalPatched = 0;

  for await (const postSnap of pageByDocId(adminDb.collection(POSTS))) {
    const patched = await fixOnePost(postSnap.ref);
    if (patched) {
      totalPatched += patched;
      console.log(`[backfill] post=${postSnap.id} set parentId:null on ${patched} comments`);
    }
  }

  console.log(`[backfill] DONE. parentId:null set on ${totalPatched} comments total.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
