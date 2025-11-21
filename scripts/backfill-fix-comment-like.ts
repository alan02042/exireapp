// scripts/backfill-fix-comment-like.ts

import { ensureAdminReady, adminDb } from '@/lib/firebase-admin';

async function run(limit = 2000) {
  // Make sure Firebase Admin is initialized
  await ensureAdminReady();

  const db = adminDb;
  if (!db) {
    throw new Error('adminDb is not initialized');
  }

  const snap = await db
    .collection('notifications')
    .where('type', '==', 'like')      // legacy
    .where('commentId', '!=', null)   // likely comment likes
    .limit(limit)
    .get();

  if (snap.empty) {
    console.log('No legacy comment-like docs found.');
    return;
  }

  const batch = db.batch();
  snap.docs.forEach((d) => {
    batch.update(d.ref, { type: 'comment_like' });
  });

  await batch.commit();
  console.log(`Updated ${snap.size} notifications to type=comment_like`);
}

run().catch(console.error);
