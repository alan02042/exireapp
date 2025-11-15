/**
 * Run:
 *   node scripts/backfill-userId.cjs --project exire-go-out-find-connections --dry
 *   node scripts/backfill-userId.cjs --project exire-go-out-find-connections
 */
const admin = require("firebase-admin");

function parseFlags() {
  const args = process.argv.slice(2);
  const flags = { project: "", dry: false, limit: undefined };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--project") flags.project = args[++i];
    else if (a === "--dry") flags.dry = true;
    else if (a === "--limit") flags.limit = parseInt(args[++i], 10);
  }
  if (!flags.project) throw new Error("Missing --project <id>");
  return flags;
}

function init(projectId) {
  if (admin.apps.length) return admin.firestore();

  // Try Service Account JSON from env (recommended)
  const keyJson = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (keyJson) {
    const cred = admin.credential.cert(JSON.parse(keyJson));
    admin.initializeApp({ credential: cred, projectId });
    return admin.firestore();
  }

  // Try GOOGLE_APPLICATION_CREDENTIALS path (if you mounted a JSON file)
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    admin.initializeApp({ projectId });
    return admin.firestore();
  }

  // Fallback: initialize with only projectId (works with ADC in Cloud envs)
  admin.initializeApp({ projectId });
  return admin.firestore();
}

async function backfillCollection(db, coll, { dry, limit }, { ensureCreatedAt = false } = {}) {
  const MAX_BATCH = 450;
  let processed = 0, mutated = 0;

  let q = db.collection(coll);
  if (limit) q = q.limit(limit);

  const snap = await q.get();
  console.log(`[${coll}] scanned: ${snap.size}`);

  let batch = db.batch();
  let inBatch = 0;

  for (const doc of snap.docs) {
    processed++;
    const data = doc.data() || {};
    const hasUserId = typeof data.userId === "string" && data.userId.length > 0;
    const hasUid = typeof data.uid === "string" && data.uid.length > 0;

    const patch = {};
    if (!hasUserId && hasUid) patch.userId = data.uid;
    if (ensureCreatedAt && !data.createdAt) patch.createdAt = admin.firestore.FieldValue.serverTimestamp();

    if (Object.keys(patch).length === 0) continue;

    mutated++;
    if (dry) {
      console.log(`[DRY] would update ${coll}/${doc.id}`, patch);
    } else {
      batch.update(doc.ref, patch);
      inBatch++;
      if (inBatch >= MAX_BATCH) {
        await batch.commit();
        batch = db.batch();
        inBatch = 0;
      }
    }
  }

  if (!dry && inBatch > 0) await batch.commit();
  console.log(`[${coll}] processed=${processed}, mutated=${mutated}${dry ? " (dry)" : ""}`);
}

(async () => {
  const flags = parseFlags();
  const db = init(flags.project);

  await backfillCollection(db, "notifications", flags, { ensureCreatedAt: true });
  await backfillCollection(db, "posts", flags);

  // If you also have a *top-level* comments collection, leave this on.
  // If comments live only under /posts/{postId}/comments, set to false.
  const hasTopLevelComments = true;
  if (hasTopLevelComments) await backfillCollection(db, "comments", flags);

  console.log("Done.");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
