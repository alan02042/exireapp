// scripts/backfill-notification-actors.ts
import { backfillNotificationActors } from '@/services/notification-service';

(async () => {
  const limit = Number(process.env.LIMIT ?? 1000);
  const removeLegacy = String(process.env.REMOVE_LEGACY ?? 'false') === 'true';

  const { scanned, updated } = await backfillNotificationActors(limit, removeLegacy);
  console.log(`[notif-actors] scanned=${scanned} updated=${updated}`);
})();
