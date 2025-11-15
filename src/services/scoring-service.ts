// src/services/scoring-service.ts
"use server";

import { ensureAdminReady, adminDb } from "@/lib/firebase-admin";
import { FieldValue } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import {
  computeBusinessScore,
  scoringSignature,
  type ComputeInput,
} from "@/lib/scoring/business-scoring";

/**
 * Cooldown for auto-rejections (ms). Tune as needed.
 * Product spec: 48 hours.
 */
const REJECT_COOLDOWN_MS = 48 * 60 * 60 * 1000;

/** Map scorer decision to canonical app status used by the Explore CTA flow. */
function mapDecisionToStatus(
  d: ReturnType<typeof computeBusinessScore>["decision"]
): "passed" | "under_review" | "rejected" {
  switch (d.status) {
    case "approved":
      return "passed";
    case "manual":
      return "under_review";
    case "denied":
    default:
      return "rejected";
  }
}

type RunResult =
  | { success: true; status: "passed" | "under_review" | "rejected"; score: number; cooldownUntil?: string }
  | { success: false; message: string };

/**
 * Re-scores a business application and persists the result.
 * - Reads the app document and applicant’s email verification state
 * - Runs the scorer
 * - Updates `/business_applications/{appId}`
 * - Returns status/score (+ cooldownUntil for rejections)
 *
 * Idempotency: if nothing material changed (by signature), still rewrites timestamps/status
 * to reflect the latest decision, which is harmless and keeps the doc fresh.
 */
export async function runBusinessScoring(appId: string): Promise<RunResult> {
  await ensureAdminReady();

  if (!appId) return { success: false, message: "Missing appId" };

  const appRef = adminDb.collection("business_applications").doc(appId);
  const appSnap = await appRef.get();
  if (!appSnap.exists) return { success: false, message: "Application not found" };

  const app = appSnap.data() || {};
  const uid: string | undefined = app.uid;
  if (!uid) return { success: false, message: "Application missing uid" };

  // Pull emailVerified from Auth (server)
  const auth = getAuth();
  const userRecord = await auth.getUser(uid).catch(() => null);
  const email = (app.contactEmail ?? app.email ?? userRecord?.email ?? null) as string | null;
  const emailVerified = !!userRecord?.emailVerified;

  // Build input for the scorer
  const input: ComputeInput = {
    userId: uid,
    email,
    emailVerified,
    phone: (app.contactPhone ?? app.phone ?? null) as string | null,
    website: (app.websiteUrl ?? app.website ?? null) as string | null,
    socials: Array.isArray(app.socials) ? app.socials : [],
  };

  // Run scoring
  const result = computeBusinessScore(input);
  const status = mapDecisionToStatus(result.decision);
  const cooldown =
    status === "rejected" ? new Date(Date.now() + REJECT_COOLDOWN_MS) : null;

  // Optional: store a simple signature of the inputs (useful to skip redundant heavy work elsewhere)
  const signature = scoringSignature(input);

  const now = FieldValue.serverTimestamp();

  // Prepare update payload
  const update: Record<string, any> = {
    status,
    score: result.score,
    breakdown: result.breakdown, // object of key -> points
    scoringSignature: signature,
    applicationDecision: {
      status,
      reason: result.decision.reason,
      decidedAt: now,
    },
    // timestamps
    updatedAt: now,
    lastStatusChangeAt: now,
  };

  if (cooldown) {
    update.cooldownUntil = cooldown;
  } else {
    // Remove any stale cooldown when not rejected
    update.cooldownUntil = FieldValue.delete();
  }

  // Write updates + audit
  const batch = adminDb.batch();
  batch.update(appRef, update);

  const auditRef = adminDb.collection("business_application_audits").doc();
  batch.set(auditRef, {
    appId,
    action: "score",
    status,
    score: result.score,
    reason: result.decision.reason,
    createdAt: now,
  });

  await batch.commit();

  return {
    success: true,
    status,
    score: result.score,
    ...(cooldown ? { cooldownUntil: cooldown.toISOString() } : {}),
  };
}
