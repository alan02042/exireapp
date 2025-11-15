// scripts/backfill-fix-comment-like.ts
import admin from '@/lib/firebase-admin';
const db = admin.firestore();

async function run(limit = 2000) {
  const snap = await db.collection('notifications')
    .where('type', '==', 'like')           // legacy
    .where('commentId', '!=', null)        // likely comment likes
    .limit(limit)
    .get();

  if (snap.empty) return console.log('No legacy comment-like docs found.');
  const batch = db.batch();
  snap.docs.forEach(d => batch.update(d.ref, { type: 'comment_like' }));
  await batch.commit();
  console.log(`Updated ${snap.size} notifications to type=comment_like`);
}
run().catch(console.error);
