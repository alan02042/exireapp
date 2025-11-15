// scripts/fix-one-parent.ts
import { adminDb } from '@/lib/firebase-admin';

const POSTS = 'posts';
const SUB   = 'comments';

async function main() {
  const postId   = process.argv[2];
  const parentId = process.argv[3];
  if (!postId || !parentId) {
    console.error('Usage: tsx scripts/fix-one-parent.ts <postId> <parentId>');
    process.exit(1);
  }

  const postRef = adminDb.collection(POSTS).doc(postId);
  const [nested, legacy] = await Promise.all([
    postRef.collection(SUB).where('parentId','==',parentId).get(),
    adminDb.collection('comments').where('postId','==',postId).where('parentId','==',parentId).get(),
  ]);

  const live =
    nested.size +
    legacy.docs.filter(d => (d.data() as any)?.deleted !== true).length;

  const nestedParentRef = postRef.collection(SUB).doc(parentId);
  const nestedParentSnap = await nestedParentRef.get();
  const targetRef = nestedParentSnap.exists
    ? nestedParentRef
    : adminDb.collection('comments').doc(parentId);

  console.log('[fix-one-parent] writing', { path: targetRef.path, live });

  await targetRef.set({ replyCount: live }, { merge: true });

  const verify = await targetRef.get();
  console.log('[verify]', { path: targetRef.path, replyCount: (verify.data() as any)?.replyCount });
}

main().catch(e => { console.error(e); process.exit(1); });
