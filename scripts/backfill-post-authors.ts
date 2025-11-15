// scripts/backfill-post-authors.ts
import * as admin from 'firebase-admin';

// --- Config toggles ---
const DRY_RUN = process.env.DRY_RUN === '1';
const INCLUDE_COUNTS = process.env.INCLUDE_COUNTS === '1'; // count comments if true
const PAGE_SIZE = 400;

// Initialize Admin SDK (uses GOOGLE_APPLICATION_CREDENTIALS or emulator)
if (admin.apps.length === 0) {
  admin.initializeApp({
    credential: admin.credential.applicationDefault(),
  });
}
const db = admin.firestore();

type UserProfile = {
  uid: string;
  name: string | null;
  handle?: string | null;
  avatarUrl?: string | null;
  photoURL?: string | null;
};

function pickAuthor(u: UserProfile | undefined | null) {
  return {
    uid: u?.uid ?? '',
    name: (u?.name ?? null) as string | null,
    handle: (u?.handle ?? null) as string | null,
    avatarUrl: (u?.avatarUrl ?? u?.photoURL ?? null) as string | null,
  };
}

async function fetchUser(uid: string, cache: Map<string, UserProfile | null>) {
  if (cache.has(uid)) return cache.get(uid) ?? null;
  const snap = await db.collection('users').doc(uid).get();
  const data = (snap.exists ? (snap.data() as any) : null) as UserProfile | null;
  if (data && !data.uid) data.uid = uid;
  cache.set(uid, data);
  return data;
}

async function countComments(postId: string): Promise<number> {
  // Optional: server-side count aggregator (efficient)
  // Requires Firestore Node SDK with .count() available
  const q = db.collection('comments').where('postId', '==', postId);
  // @ts-ignore - count() exists in recent SDKs
  const agg = await q.count().get();
  // @ts-ignore
  return agg.data().count as number;
}

async function run() {
  console.log('Backfill starting…',
    `DRY_RUN=${DRY_RUN ? 'yes' : 'no'}`, `INCLUDE_COUNTS=${INCLUDE_COUNTS ? 'yes' : 'no'}`);

  const userCache = new Map<string, UserProfile | null>();
  let processed = 0;
  let updated = 0;

  let lastDoc: FirebaseFirestore.QueryDocumentSnapshot | null = null;

  while (true) {
    let q = db.collection('posts').orderBy('createdAt').limit(PAGE_SIZE);
    if (lastDoc) q = q.startAfter(lastDoc);

    const snap = await q.get();
    if (snap.empty) break;

    const batch = db.batch();

    for (const doc of snap.docs) {
      processed++;
      const d = doc.data() as any;

      // Detect whether this post needs backfill
      const hasNested =
        d.author && typeof d.author === 'object' && d.author.uid && d.author.name !== undefined;
      const hasFlat = d.authorId && (d.authorName !== undefined);

      // Also prepare optional commentsCount backfill
      const needsCommentsCount =
        INCLUDE_COUNTS && (d.commentsCount === undefined || d.commentsCount === null);

      if (hasNested && hasFlat && !needsCommentsCount) {
        continue; // nothing to do
      }

      // Determine the user id we can trust
      const uid: string | undefined = d.userId || d.author?.uid || d.authorId;
      if (!uid) {
        console.warn(`Post ${doc.id} has no userId/author uid; skipping.`);
        continue;
      }

      const user = await fetchUser(uid, userCache);
      if (!user) {
        console.warn(`User ${uid} not found for post ${doc.id}; filling minimal author.`);
      }
      const author = pickAuthor(user);

      const payload: any = {};

      if (!hasNested) payload.author = author;
      if (!hasFlat) {
        payload.authorId = uid;
        payload.authorName = author.name;
        payload.authorHandle = author.handle;
        payload.authorAvatarUrl = author.avatarUrl;
      }

      if (needsCommentsCount) {
        try {
          payload.commentsCount = await countComments(doc.id);
        } catch (e) {
          console.warn(`countComments failed for ${doc.id}:`, e);
        }
      }

      if (Object.keys(payload).length === 0) continue;

      updated++;
      if (!DRY_RUN) {
        batch.update(doc.ref, payload, { merge: true });
      } else {
        console.log(`[DRY_RUN] would update post ${doc.id} with`, payload);
      }
    }

    if (!DRY_RUN) await batch.commit();

    lastDoc = snap.docs[snap.docs.length - 1];
    console.log(
      `Processed: ${processed}  Updated: ${updated}  (last=${lastDoc.id})`
    );
  }

  console.log('Backfill finished. Processed:', processed, 'Updated:', updated);
}

run().catch((err) => {
  console.error('Backfill crashed:', err);
  process.exit(1);
});
