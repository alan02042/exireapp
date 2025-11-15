// src/services/business-application-service.server.ts
"use server";

import { ensureAdminReady, adminDb } from "@/lib/firebase-admin";
import { FieldValue } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import {
  SubmitBusinessApplicationSchema,
  type SubmitBusinessApplicationInput,
  type SocialLink,
} from "@/features/business-applications/schema";
import { USER_PROFILE_COLLECTION } from "@/lib/constants";

/* ────────────────────────────────────────────────────────────
 * Types
 * ──────────────────────────────────────────────────────────── */

export type AppStatus = "submitted" | "under_review" | "rejected" | "approved" | "passed";

export type CreatedApplication = {
  id: string;
  status: AppStatus;
  score: number;
  cooldownUntil?: string;
};

export type ApproveOptions = {
  businessId?: string;
  capabilities?: {
    canPostEvents?: boolean;
    canCreateSponsoredPosts?: boolean; // ✅ standardized key
  };
  setRoleBusiness?: boolean; // default true
};

export type BusinessApplication = {
  id: string;
  uid: string;
  legalName: string | null;
  businessType?: "sole_prop" | "incorporated" | "cooperative" | "nonprofit" | null;
  address: string | null;
  websiteUrl: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  socials: SocialLink[];
  wantsAdvertising?: boolean;
  status: AppStatus;
  score?: number;
  checks?: Array<{ key: string; label: string; passed: boolean; weight: number }>;
  cooldownUntil?: Date | null;
  createdAt?: Date | null;
  updatedAt?: Date | null;
  lastStatusChangeAt?: Date | null;
  businessId?: string | null;
};

/* ────────────────────────────────────────────────────────────
 * Utilities
 * ──────────────────────────────────────────────────────────── */

/** Resolve canonical /users/{id} doc id for a given auth UID. */
async function resolveUserDocIdForUid(uid: string): Promise<string> {
  // 1) direct doc id == uid
  const direct = await adminDb.collection(USER_PROFILE_COLLECTION).doc(uid).get();
  if (direct.exists) return uid;

  // 2) fallback: doc where field 'uid' matches
  const byUid = await adminDb
    .collection(USER_PROFILE_COLLECTION)
    .where("uid", "==", uid)
    .limit(1)
    .get();

  if (!byUid.empty) return byUid.docs[0].id;

  // If nothing exists yet, default to uid (first doc will be keyed as uid)
  return uid;
}

/* ────────────────────────────────────────────────────────────
 * Scoring (same spirit as API route)
 * ──────────────────────────────────────────────────────────── */

const REJECT_COOLDOWN_MS = 48 * 60 * 60 * 1000; // 48h
const PASS_THRESHOLD = 70;
const REVIEW_THRESHOLD_MIN = 40;

const freeEmailDomains = new Set([
  "gmail.com",
  "yahoo.com",
  "outlook.com",
  "hotmail.com",
  "icloud.com",
  "proton.me",
  "aol.com",
  "live.com",
]);

function emailDomain(email?: string) {
  if (!email) return "";
  const m = email.toLowerCase().match(/@([^@]+)$/);
  return m ? m[1] : "";
}

function urlish(v?: string | null) {
  if (!v) return false;
  const s = String(v).trim();
  if (!s) return false;
  try {
    const u = new URL(s);
    return !!u.protocol && !!u.host;
  } catch {
    return false;
  }
}

type Check = { key: string; label: string; passed: boolean; weight: number };

function computeChecks(input: SubmitBusinessApplicationInput): Check[] {
  const domain = emailDomain(input.contactEmail);
  const hasCustomEmail = !!domain && !freeEmailDomains.has(domain);
  const hasWebsite = urlish(input.websiteUrl);
  const socials = (input.socials || []).filter((s) => urlish(s.url));
  const hasAnySocial = socials.length > 0;

  return [
    { key: "email_custom_domain", label: "Email uses a custom domain", passed: hasCustomEmail, weight: 20 },
    { key: "website_present", label: "Website present & valid", passed: hasWebsite, weight: 20 },
    { key: "social_presence", label: "At least one social link", passed: hasAnySocial, weight: 20 },
    {
      key: "address_present",
      label: "Business address present",
      passed: !!input.address && input.address.trim().length >= 5,
      weight: 15,
    },
    {
      key: "phone_present",
      label: "Business phone present",
      passed: !!input.contactPhone && input.contactPhone.trim().length >= 7,
      weight: 10,
    },
    {
      key: "business_type",
      label: "Business type provided",
      passed: !!input.businessType,
      weight: 15,
    },
  ];
}

function computeScore(checks: Check[]) {
  const total = checks.reduce((s, c) => s + c.weight, 0) || 1;
  const earned = checks.reduce((s, c) => s + (c.passed ? c.weight : 0), 0);
  const pct = Math.round((earned / total) * 100);
  return { total, earned, pct };
}

function decideStatus(scorePct: number): AppStatus {
  if (scorePct >= PASS_THRESHOLD) return "passed"; // fast-path approval UX
  if (scorePct >= REVIEW_THRESHOLD_MIN) return "under_review";
  return "rejected";
}

/* ────────────────────────────────────────────────────────────
 * Public server helpers
 * ──────────────────────────────────────────────────────────── */

/**
 * Validate and create a business application; compute score and write status.
 * Returns the created id + decision info.
 */
export async function createBusinessApplication(
  uid: string,
  payload: SubmitBusinessApplicationInput
): Promise<CreatedApplication> {
  await ensureAdminReady();

  const parsed = SubmitBusinessApplicationSchema.parse(payload);

  const checks = computeChecks(parsed);
  const { pct: score } = computeScore(checks);
  const status = decideStatus(score);
  const cooldownUntil = status === "rejected" ? new Date(Date.now() + REJECT_COOLDOWN_MS) : null;

  const now = FieldValue.serverTimestamp();

  const doc = {
    // Store BOTH for rules/back-compat
    uid,
    userId: uid, // 👈 ensures your rules that check resource.data.userId work
    legalName: parsed.legalName,
    businessType: parsed.businessType,
    address: parsed.address ?? null,
    websiteUrl: parsed.websiteUrl ?? null,
    contactEmail: parsed.contactEmail,
    contactPhone: parsed.contactPhone ?? null,
    socials: (parsed.socials || []).map((s) => ({ type: s.type, url: s.url })),
    wantsAdvertising: !!parsed.wantsAdvertising,

    status,
    score,
    checks,
    cooldownUntil: cooldownUntil ? cooldownUntil : null, // JS Date ok in Admin SDK

    createdAt: now,
    updatedAt: now,
    lastStatusChangeAt: now,
  };

  const ref = await adminDb.collection("business_applications").add(doc);

  return {
    id: ref.id,
    status,
    score,
    ...(cooldownUntil ? { cooldownUntil: cooldownUntil.toISOString() } : {}),
  };
}

/**
 * Get the most recent application for a given user (by createdAt DESC).
 */
export async function getLatestBusinessApplication(uid: string): Promise<BusinessApplication | null> {
  await ensureAdminReady();
  if (!uid) return null;

  const snap = await adminDb
    .collection("business_applications")
    .where("uid", "==", uid)
    .orderBy("createdAt", "desc")
    .limit(1)
    .get();

  if (snap.empty) return null;

  const doc = snap.docs[0];
  const data = doc.data() || {};

  const asDate = (v: any): Date | null =>
    !v ? null : v._seconds ? new Date(v._seconds * 1000) : new Date(v);

  return {
    id: doc.id,
    uid: String(data.uid ?? ""),
    legalName: data.legalName ?? null,
    businessType: data.businessType ?? null,
    address: data.address ?? null,
    websiteUrl: data.websiteUrl ?? null,
    contactEmail: data.contactEmail ?? null,
    contactPhone: data.contactPhone ?? null,
    socials: Array.isArray(data.socials) ? data.socials : [],
    wantsAdvertising: !!data.wantsAdvertising,
    status: (data.status ?? "submitted") as AppStatus,
    score: typeof data.score === "number" ? data.score : undefined,
    checks: Array.isArray(data.checks) ? data.checks : undefined,
    cooldownUntil: asDate(data.cooldownUntil),
    createdAt: asDate(data.createdAt),
    updatedAt: asDate(data.updatedAt),
    lastStatusChangeAt: asDate(data.lastStatusChangeAt),
    businessId: data.businessId ?? null,
  };
}

/**
 * Mark an application as under_review (manual escalation).
 */
export async function markUnderReview(
  appId: string,
  actorUid: string
): Promise<{ success: true } | { success: false; message: string }> {
  await ensureAdminReady();
  if (!appId) return { success: false, message: "Missing appId" };

  const appRef = adminDb.collection("business_applications").doc(appId);
  const snap = await appRef.get();
  if (!snap.exists) return { success: false, message: "Application not found" };

  const now = FieldValue.serverTimestamp();

  const batch = adminDb.batch();

  batch.update(appRef, {
    status: "under_review",
    manuallyEscalated: true,
    cooldownUntil: FieldValue.delete(),
    updatedAt: now,
    lastStatusChangeAt: now,
  });

  const auditRef = adminDb.collection("business_application_audits").doc();
  batch.set(auditRef, {
    appId,
    action: "mark_under_review",
    actorUid,
    createdAt: now,
  });

  await batch.commit();

  return { success: true };
}

/**
 * Approve an application:
 *  - create /businesses/{businessId} (verified + capabilities mirrored)
 *  - set custom claims (businessVerified: true, + optional capabilities)
 *  - update user profile mirrors (canonical /users/{id})
 *  - mark application approved
 */
export async function approveBusinessApplication(
  appId: string,
  opts: ApproveOptions = {}
): Promise<{ success: true; businessId: string } | { success: false; message: string }> {
  await ensureAdminReady();
  if (!appId) return { success: false, message: "Missing appId" };

  const appRef = adminDb.collection("business_applications").doc(appId);
  const appSnap = await appRef.get();
  if (!appSnap.exists) return { success: false, message: "Application not found" };

  const app = appSnap.data() || {};
  const applicantUid: string | undefined = app.uid;
  if (!applicantUid) return { success: false, message: "Application missing uid" };

  const currentStatus = String(app.status || "").toLowerCase();
  if (currentStatus === "approved" || currentStatus === "passed") {
    const existingBusinessId = app.businessId ?? applicantUid;
    return { success: true, businessId: existingBusinessId };
  }

  const businessId = (opts.businessId || applicantUid).trim();

  const businessRef = adminDb.collection("businesses").doc(businessId);

  // 🔎 Mirror to canonical user doc id (not always equal to uid)
  const canonicalUserId = await resolveUserDocIdForUid(applicantUid);
  const userRef = adminDb.collection(USER_PROFILE_COLLECTION).doc(canonicalUserId);

  const now = FieldValue.serverTimestamp();

  // Prepare claims
  const auth = getAuth();
  const existingClaims = ((await auth.getUser(applicantUid)).customClaims || {}) as Record<string, any>;

  const nextCapabilities = {
    ...(existingClaims.capabilities || {}),
    ...(opts.capabilities || {}),
    // Sensible default: allow posting events upon approval unless explicitly disabled
    canPostEvents:
      opts.capabilities?.canPostEvents !== undefined
        ? !!opts.capabilities.canPostEvents
        : true,
  };

  const claimsPatch: Record<string, any> = {
    businessVerified: true,
    capabilities: nextCapabilities,
  };
  if (opts.setRoleBusiness !== false) {
    claimsPatch.role = "business";
  }

  // Firestore writes
  const batch = adminDb.batch();

  // /businesses/{businessId}
  batch.set(
    businessRef,
    {
      id: businessId,
      ownerUid: applicantUid,
      legalName: app.legalName ?? app.businessName ?? null,
      businessType: app.businessType ?? null,
      address: app.address ?? null,
      websiteUrl: app.websiteUrl ?? null,
      contactEmail: app.contactEmail ?? null,
      contactPhone: app.contactPhone ?? null,
      socials: Array.isArray(app.socials) ? app.socials : [],
      wantsAdvertising: !!app.wantsAdvertising,
      status: "active",
      verified: true, // ✅ mirror verification on the business profile
      capabilities: {
        // include only defined keys to keep doc tidy
        ...(nextCapabilities.canCreateSponsoredPosts !== undefined
          ? { canCreateSponsoredPosts: !!nextCapabilities.canCreateSponsoredPosts }
          : {}),
      },
      applicationId: appId,
      createdAt: app.createdAt ?? now,
      updatedAt: now,
    },
    { merge: true }
  );

  // /users/{id} mirror (canonical id)
  batch.set(
    userRef,
    {
      role: claimsPatch.role ?? FieldValue.delete(),
      businessVerified: true,
      capabilities: nextCapabilities,
      businessId,
      claimsVersion: FieldValue.increment(1),
      lastClaimsUpdatedAt: now,
      updatedAt: now,
    },
    { merge: true }
  );

  // application status update
  batch.update(appRef, {
    status: "approved",
    decisionAt: now,
    decidedBy: "system", // or pass actor uid if needed
    updatedAt: now,
    businessId,
  });

  // audit trail
  const auditRef = adminDb.collection("business_application_audits").doc();
  batch.set(auditRef, {
    appId,
    action: "approve",
    actorUid: "system",
    createdAt: now,
    previousStatus: currentStatus || null,
    nextStatus: "approved",
  });

  await batch.commit();

  // Custom claims LAST (so reads see mirrored profile immediately on next token refresh)
  await auth.setCustomUserClaims(applicantUid, {
    ...existingClaims,
    ...claimsPatch,
  });

  return { success: true, businessId };
}
