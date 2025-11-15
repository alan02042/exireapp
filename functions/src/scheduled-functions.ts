// functions/src/scheduled-functions.ts
import * as functions from "firebase-functions/v2";
import * as admin from "firebase-admin";

const logger = functions.logger;

// 🔐 Ensure Admin is initialized (safe even if already done elsewhere)
if (admin.apps.length === 0) {
  admin.initializeApp();
}

/**
 * Helper: combine "YYYY-MM-DD" + "HH:mm" (or "h:mm am/pm") into a Date.
 */
function combineDateAndTime(dateStr: string, timeStr: string): Date | null {
  if (!dateStr || !timeStr) {
    logger.warn("combineDateAndTime: Missing dateStr or timeStr", { dateStr, timeStr });
    return null;
  }
  const dateParts = dateStr.split("-");
  if (dateParts.length !== 3) {
    logger.warn("combineDateAndTime: Invalid dateStr format", { dateStr });
    return null;
  }
  const [year, month, day] = dateParts.map(Number);

  let hours = 0;
  let minutes = 0;

  const timeMatch = String(timeStr).toLowerCase().match(/(\d{1,2}):(\d{2})\s*(am|pm)?/);
  if (timeMatch) {
    hours = parseInt(timeMatch[1], 10);
    minutes = parseInt(timeMatch[2], 10);
    const period = timeMatch[3];
    if (period === "pm" && hours < 12) hours += 12;
    else if (period === "am" && hours === 12) hours = 0;
  } else {
    const twentyFourHourMatch = String(timeStr).match(/(\d{1,2}):(\d{2})/);
    if (twentyFourHourMatch) {
      hours = parseInt(twentyFourHourMatch[1], 10);
      minutes = parseInt(twentyFourHourMatch[2], 10);
    } else {
      logger.warn("combineDateAndTime: Invalid timeStr format", { timeStr });
      return null;
    }
  }

  if ([year, month, day, hours, minutes].some((n) => Number.isNaN(n))) {
    logger.warn("combineDateAndTime: NaN encountered after parsing", { year, month, day, hours, minutes });
    return null;
  }

  return new Date(year, month - 1, day, hours, minutes);
}

/**
 * Recursively delete documents in a collection (kept as-is).
 */
async function deleteCollection(
  dbInstance: admin.firestore.Firestore,
  collectionPath: string,
  batchSize: number
): Promise<void> {
  const collectionRef = dbInstance.collection(collectionPath);
  const query = collectionRef.orderBy(admin.firestore.FieldPath.documentId()).limit(batchSize);
  return new Promise((resolve, reject) => {
    deleteQueryBatch(dbInstance, query, resolve, reject);
  });
}

async function deleteQueryBatch(
  dbInstance: admin.firestore.Firestore,
  query: admin.firestore.Query,
  resolve: () => void,
  reject: (error: any) => void
) {
  try {
    const snapshot = await query.get();
    if (snapshot.size === 0) {
      resolve();
      return;
    }
    const batch = dbInstance.batch();
    snapshot.docs.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
    process.nextTick(() => deleteQueryBatch(dbInstance, query, resolve, reject));
  } catch (error) {
    logger.error("Error in deleteQueryBatch", error);
    reject(error);
  }
}

/* ──────────────────────────────────────────────────────────────────────────────
   Notify members when a group (venture) expires — ID-first vocabulary
   ────────────────────────────────────────────────────────────────────────────── */

const NOTIF_BATCH_SIZE = 400;

/**
 * Collect member **ids** for a group.
 * - Primary:   groups/{groupId}/members (doc id == member id)
 * - Fallback:  groups/{groupId}/joinRequests where status in ['approved','accepted']
 *              (looks for one of: data.userId | data.id | data.memberId | data.uid for legacy)
 * - Optionally includes organizerId
 */
async function getGroupRecipientIds(
  db: admin.firestore.Firestore,
  groupId: string,
  organizerId?: string | null
): Promise<Set<string>> {
  const ids = new Set<string>();

  // members subcollection
  try {
    const memSnap = await db.collection(`groups/${groupId}/members`).get();
    memSnap.forEach((d) => ids.add(d.id)); // member doc id == user id
  } catch (e) {
    logger.warn(`members subcollection read failed for ${groupId} (will try joinRequests)`, { error: String(e) });
  }

  // fallback: approved/accepted joinRequests
  if (ids.size === 0) {
    try {
      const jrSnap = await db
        .collection(`groups/${groupId}/joinRequests`)
        .where("status", "in", ["approved", "accepted"])
        .get();
      jrSnap.forEach((d) => {
        const x = d.data() || {};
        const id =
          (x.userId ?? x.id ?? x.memberId ?? x.uid ?? "").toString(); // prefer `id`, support legacy fields
        if (id) ids.add(id);
      });
    } catch (e) {
      logger.warn(`joinRequests read failed for ${groupId}`, { error: String(e) });
    }
  }

  if (organizerId) ids.add(organizerId);
  ids.delete(""); // cleanup
  return ids;
}

/** Write "event ended" notifications for recipients. */
async function notifyGroupExpired(
  db: admin.firestore.Firestore,
  groupId: string,
  groupTitle: string,
  recipients: Set<string>
): Promise<number> {
  if (recipients.size === 0) return 0;

  const all = Array.from(recipients);
  let sent = 0;

  // Chunk to avoid huge batches
  for (let i = 0; i < all.length; i += NOTIF_BATCH_SIZE) {
    const chunk = all.slice(i, i + NOTIF_BATCH_SIZE);
    const batch = db.batch();

    for (const id of chunk) {
      const ref = db.collection("notifications").doc();
      batch.set(ref, {
        recipientId: String(id), // 🔒 ensure string
        type: "system",
        title: "Event ended",
        body: `The event "${groupTitle}" has ended.`,
        isRead: false,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        schemaVersion: 1,
      });
    }

    await batch.commit();
    sent += chunk.length;
  }

  return sent;
}

/* ──────────────────────────────────────────────────────────────────────────────
   SCHEDULED CLEANUP (existing behavior)
   ────────────────────────────────────────────────────────────────────────────── */

export const deleteExpiredVentures = functions.scheduler.onSchedule(
  {
    schedule: "every 1 hours",
    timeZone: "UTC",
    timeoutSeconds: 540,
    memory: "256MiB",
  },
  async (event) => {
    const db = admin.firestore();
    logger.info("Scheduled function deleteExpiredVentures triggered.", {
      jobName: event.jobName,
      scheduleTime: event.scheduleTime,
    });

    const now = new Date();
    const groupsRef = db.collection("groups");
    const query = groupsRef.where("isRecurring", "==", false);

    try {
      const snapshot = await query.get();
      if (snapshot.empty) {
        logger.info("No non-recurring groups found to check for expiration.");
        return;
      }

      const batch = db.batch();
      let groupsToDeleteCount = 0;

      for (const doc of snapshot.docs) {
        const group: any = doc.data();
        const groupId = doc.id;

        if (!group.eventDate || !group.eventTime) {
          logger.warn(`Group ${groupId} is non-recurring but missing eventDate or eventTime. Skipping.`);
          continue;
        }

        const eventDateTime = combineDateAndTime(group.eventDate, group.eventTime);
        if (!eventDateTime) {
          logger.warn(`Could not parse eventDate/Time for group ${groupId}. Skipping.`, {
            eventDate: group.eventDate,
            eventTime: group.eventTime,
          });
          continue;
        }

        if (eventDateTime < now) {
          // 🔔 Notify members before deletion (best-effort)
          try {
            const recipients = await getGroupRecipientIds(db, groupId, group.organizerId ?? null);
            const sent = await notifyGroupExpired(
              db,
              groupId,
              group.name ?? group.title ?? "Event",
              recipients
            );
            logger.info(`Notified ${sent} member(s) for expired group ${groupId}.`);
          } catch (e) {
            logger.error(`Failed to notify members for group ${groupId}:`, e);
          }

          // Delete group doc
          logger.info(
            `Marking group ${groupId} (${group.name ?? group.title ?? "Untitled"}) for deletion; event time ${eventDateTime.toISOString()} has passed.`
          );
          batch.delete(doc.ref);
          groupsToDeleteCount++;

          // Delete subcollections before committing the batch
          const subcollections = ["joinRequests", "messages", "members"];
          for (const subcollection of subcollections) {
            const subcollectionPath = `groups/${groupId}/${subcollection}`;
            logger.info(`Attempting to delete subcollection: ${subcollectionPath}`);
            await deleteCollection(db, subcollectionPath, 50).catch((err) => {
              logger.error(`Failed to delete subcollection ${subcollectionPath} for group ${groupId}`, err);
            });
          }
        }
      }

      if (groupsToDeleteCount > 0) {
        await batch.commit();
        logger.info(`Successfully deleted ${groupsToDeleteCount} expired groups.`);
      } else {
        logger.info("No groups were past their event time to delete in this run.");
      }
      return;
    } catch (error) {
      logger.error("Error processing groups for deletion:", error);
      return; // graceful exit
    }
  }
);
