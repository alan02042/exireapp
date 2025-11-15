// scripts/backfill-comments-deleted-false.ts
import { adminDb } from '@/lib/firebase-admin';

async function run() {
  // 1) Nested comments under each post
  const posts = await adminDb.collection('posts').select().get();
  let updated = 0;

  for (const post of posts.docs) {
    const col = post.ref.collection('comments');
    const snap = await col.get();
    const batch = adminDb.batch();
    let n = 0;
    for (const d of snap.docs) {
      const data = d.data() as any;
      if (typeof data.deleted === 'undefined') {
        batch.update(d.ref, { deleted: false });
        n++;
      }
    }
    if (n) {
      await batch.commit();
      updated += n;
    }
  }

  // 2) Legacy /comments
  {
    const snap = await adminDb.collection('comments').get();
    const batch = adminDb.batch();
    let n = 0;
    for (const d of snap.docs) {
      const data = d.data() as any;
      if (typeof data.deleted === 'undefined') {
        batch.update(d.ref, { deleted: false });
        n++;
      }
    }
    if (n) {
      await batch.commit();
      updated += n;
    }
  }

  console.log(`Backfill done. Set deleted:false on ${updated} docs.`);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
