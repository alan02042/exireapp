// scripts/fix-notifications-strong.cjs
const admin = require("firebase-admin");
if (!admin.apps.length) admin.initializeApp();
const db = admin.firestore();

const DRY_RUN = process.env.DRY_RUN === "1";
const BATCH_SIZE = 400;

(async function main() {
  const snap = await db.collection("notifications").get();
  let batch = db.batch(), n = 0, updated = 0;

  for (const doc of snap.docs) {
    const d = doc.data() || {};
    const patch = {};
    if (typeof d.recipientId !== "string" || !d.recipientId) {
      if (d.userId != null) patch.recipientId = String(d.userId);
      else if (d.recipientId != null) patch.recipientId = String(d.recipientId);
      else continue;
    }
    if (!d.createdAt) patch.createdAt = admin.firestore.FieldValue.serverTimestamp();
    if (typeof d.isRead !== "boolean") patch.isRead = !!d.isRead;
    if (d.schemaVersion !== 1) patch.schemaVersion = 1;

    if (!Object.keys(patch).length) continue;

    if (DRY_RUN) { console.log('[dry-run]', doc.id, '->', patch); updated++; continue; }

    batch.update(doc.ref, patch);
    if (++n % BATCH_SIZE === 0) { await batch.commit(); batch = db.batch(); }
    updated++;
  }
  if (n % BATCH_SIZE) await batch.commit();
  console.log(`Done. Updated ~${updated}. DRY_RUN=${DRY_RUN?'1':'0'}`);
})().catch(e => (console.error(e), process.exit(1)));
