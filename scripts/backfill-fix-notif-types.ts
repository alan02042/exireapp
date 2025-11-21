// scripts/backfill-fix-notif-types.ts
import { ensureAdminReady, adminDb } from '../src/lib/firebase-admin';

async function run(limit = 2000) {
  await ensureAdminReady();

  const db = adminDb;
  if (!db) {
    throw new Error('adminDb is not initialized');
  }

  const q = db
    .collection('notifications')
    .where('type', '==', 'post_comment')
    .limit(limit);

  const snap = await q.get();
  if (snap.empty) {
    console.log('No post_comment docs to update.');
    return;
  }

  const batch = db.batch();
  snap.docs.forEach((d) => batch.update(d.ref, { type: 'comment' }));
  await batch.commit();
  console.log(`Updated ${snap.size} notifications to type=comment`);
}

run().catch(console.error);
