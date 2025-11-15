// src/services/handle-client.ts❗ SERVER-ONLY
import { adminDb } from "@/lib/firebase-admin";
import { FieldValue } from "firebase-admin/firestore";

const HANDLES = "handles";

/**
 * Server-side normalization for handle bases.
 * Mirrors the client-side rules but avoids importing client modules here.
 * - strip diacritics
 * - lowercase
 * - allow only [a-z0-9._-]
 * - collapse consecutive separators to a single '-'
 * - trim leading/trailing separators
 * - clamp to 30 chars (matches HANDLE_REGEX)
 */
export function normalizeHandleBase(input: string) {
  const raw = String(input || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "") // strip diacritics
    .trim()
    .toLowerCase();

  return raw
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9._-]/g, "")
    .replace(/[._-]{2,}/g, "-")
    .replace(/^[-._]+|[-._]+$/g, "")
    .slice(0, 30);
}

/**
 * Reserve a unique handle atomically by creating /handles/{handle} in a transaction.
 * Returns the chosen handle (bare, without "@").
 *
 * If a candidate already exists and is owned by the same uid, it is returned (idempotent).
 */
export async function reserveUniqueHandle(
  baseInput: string,
  opts: { uid: string; type: "business" | "user" }
): Promise<string> {
  const base =
    normalizeHandleBase(baseInput) ||
    (opts.type === "business" ? "business" : "user");

  // Helper to build "base123" while respecting the 30-char limit
  const withSuffix = (suffix: number) => {
    if (suffix === 0) return base;
    const s = String(suffix);
    // leave room for suffix while keeping at least 1 char from base
    const head = base.slice(0, Math.max(1, 30 - s.length));
    return `${head}${s}`;
  };

  // Try base, base1..base9999
  for (let i = 0; i <= 9999; i++) {
    const candidate = withSuffix(i);
    const docRef = adminDb.collection(HANDLES).doc(candidate);

    try {
      await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(docRef);

        if (snap.exists) {
          const data = snap.data() as { uid?: string } | undefined;
          if (data?.uid === opts.uid) {
            // Already reserved for this user — idempotent success.
            return;
          }
          // Force transaction abort so we try next suffix
          throw new Error("TAKEN");
        }

        tx.set(docRef, {
          uid: opts.uid,
          type: opts.type,
          createdAt: FieldValue.serverTimestamp(),
        });
      });

      // success on first commit
      return candidate;
    } catch (e: any) {
      if (e?.message === "TAKEN") continue; // try next suffix
      throw e;
    }
  }

  throw new Error("No available handle variants (exhausted 10,000 attempts).");
}
