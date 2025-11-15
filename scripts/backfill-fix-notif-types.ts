// scripts/backfill-fix-notif-types.ts
import admin from '@/lib/firebase-admin';

async function run(limit = 2000) {
  const db = admin.firestore();
  const q = db.collection('notifications').where('type', '==', 'post_comment').limit(limit);
  const snap = await q.get();
  if (snap.empty) return console.log('No post_comment docs to update.');

  const batch = db.batch();
  snap.docs.forEach((d) => batch.update(d.ref, { type: 'comment' }));
  await batch.commit();
  console.log(`Updated ${snap.size} notifications to type=comment`);
}
run().catch(console.error);
