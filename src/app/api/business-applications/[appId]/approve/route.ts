// src/app/api/business-applications/[appId]/approve/route.ts
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureAdminReady, adminAuth, adminDb } from "@/lib/firebase-admin";
import { FieldValue } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { USER_PROFILE_COLLECTION } from "@/lib/constants";

/** Next config */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

/** Helpers */
function cacheOff() {
  return { "Cache-Control": "no-store" as const, Vary: "Cookie" as const };
}

const Body = z.object({
  /** Optional separate business namespace; defaults to applicant uid */
  businessId: z.string().trim().min(1).max(200).optional(),
  /** Optional capabilities to grant immediately */
  capabilities: z
    .object({
      canPostEvents: z.boolean().optional(),
      canCreateSponsoredPosts: z.boolean().optional(), // ✅ standardized key
    })
    .optional(),
  /** Also set role: "business" (default true) */
  setRoleBusiness: z.boolean().optional().default(true),
});

function bearer(req: NextRequest): string | null {
  const m = (req.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i);
  return m?.[1]?.trim() || null;
}

function cookieCandidates(): string[] {
  const explicit = process.env.SESSION_COOKIE_NAME?.trim();
  return explicit ? [explicit, "__Host-session", "session"] : ["__Host-session", "session"];
}

async function requireAdmin(req: NextRequest): Promise<{ uid: string; roles: string[] }> {
  // Prefer session cookie (revocation-aware)
  for (const name of cookieCandidates()) {
    const v = req.cookies.get(name)?.value;
    if (v) {
      const d = await adminAuth.verifySessionCookie(v, true);
      const roles = (d as any)?.roles ?? [];
      if (Array.isArray(roles) && roles.includes("admin")) return { uid: d.uid, roles };
    }
  }
  // Fallback: ID token
  const tok = bearer(req);
  if (tok) {
    const d = await adminAuth.verifyIdToken(tok, true);
    const roles = (d as any)?.roles ?? [];
    if (Array.isArray(roles) && roles.includes("admin")) return { uid: d.uid, roles };
  }
  throw new Error("Unauthorized");
}

/** Resolve canonical /users/{id} doc id for a given auth UID. */
async function resolveUserDocIdForUid(uid: string): Promise<string> {
  const direct = await adminDb.collection(USER_PROFILE_COLLECTION).doc(uid).get();
  if (direct.exists) return uid;
  const byUid = await adminDb
    .collection(USER_PROFILE_COLLECTION)
    .where("uid", "==", uid)
    .limit(1)
    .get();
  if (!byUid.empty) return byUid.docs[0].id;
  return uid; // safe default if profile not created yet
}

/** Route */
export async function POST(req: NextRequest, { params }: { params: { appId: string } }) {
  try {
    await ensureAdminReady();

    // AuthZ
    let adminCaller: { uid: string; roles: string[] };
    try {
      adminCaller = await requireAdmin(req);
    } catch {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401, headers: cacheOff() });
    }

    // Parse body
    const raw = await req.json().catch(() => ({}));
    const parsed = Body.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: "Invalid payload", issues: parsed.error.flatten() },
        { status: 400, headers: cacheOff() }
      );
    }
    const body = parsed.data;

    const appId = params.appId?.trim();
    if (!appId) {
      return NextResponse.json({ success: false, message: "Missing appId" }, { status: 400, headers: cacheOff() });
    }

    // Load the application
    const appRef = adminDb.collection("business_applications").doc(appId);
    const appSnap = await appRef.get();
    if (!appSnap.exists) {
      return NextResponse.json({ success: false, message: "Application not found" }, { status: 404, headers: cacheOff() });
    }
    const app = appSnap.data() || {};
    const applicantUid: string | undefined = app.uid;
    if (!applicantUid) {
      return NextResponse.json(
        { success: false, message: "Application is missing applicant uid" },
        { status: 422, headers: cacheOff() }
      );
    }

    // Prevent double-approval
    const currentStatus = String(app.status || "").toLowerCase();
    if (currentStatus === "approved" || currentStatus === "passed") {
      return NextResponse.json(
        { success: true, message: "Already approved", businessId: app.businessId ?? applicantUid },
        { status: 200, headers: cacheOff() }
      );
    }

    // Decide businessId
    const businessId = body.businessId?.trim() || applicantUid;

    // Prepare claims: merge capability flags with existing custom claims
    const auth = getAuth();
    const existingClaims = ((await auth.getUser(applicantUid)).customClaims || {}) as Record<string, any>;
    const mergedCaps = {
      ...(existingClaims.capabilities || {}),
      ...(body.capabilities || {}),
      // Sensible default: allow posting once approved
      canPostEvents: body.capabilities?.canPostEvents ?? true,
    };

    const claimsPatch: Record<string, any> = {
      businessVerified: true,
      capabilities: mergedCaps, // includes canCreateSponsoredPosts if provided
      ...(body.setRoleBusiness !== false ? { role: "business" } : {}),
    };

    // Build business doc (mirror verification & capability for UI)
    const businessDoc = {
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
      applicationId: appId,
      verified: true, // ✅
      capabilities: {
        ...(mergedCaps.canCreateSponsoredPosts !== undefined
          ? { canCreateSponsoredPosts: !!mergedCaps.canCreateSponsoredPosts }
          : {}),
      },
      createdAt: app.createdAt ?? FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    // Firestore writes in a batch
    const canonicalUserId = await resolveUserDocIdForUid(applicantUid);
    const userRef = adminDb.collection(USER_PROFILE_COLLECTION).doc(canonicalUserId);
    const businessRef = adminDb.collection("businesses").doc(businessId);
    const now = FieldValue.serverTimestamp();

    const batch = adminDb.batch();

    // Upsert business
    batch.set(businessRef, businessDoc, { merge: true });

    // Update user profile mirrors for UI + claimsVersion bump
    batch.set(
      userRef,
      {
        role: claimsPatch.role ?? FieldValue.delete(),
        businessVerified: true,
        capabilities: mergedCaps,
        businessId,
        claimsVersion: FieldValue.increment(1),
        lastClaimsUpdatedAt: now,
        updatedAt: now,
      },
      { merge: true }
    );

    // Update application status
    batch.update(appRef, {
      status: "approved",
      decisionAt: now,
      decidedBy: adminCaller.uid,
      updatedAt: now,
      businessId,
    });

    // Optional audit trail
    const auditRef = adminDb.collection("business_application_audits").doc();
    batch.set(auditRef, {
      appId,
      action: "approve",
      actorUid: adminCaller.uid,
      actorRoles: adminCaller.roles,
      createdAt: now,
      previousStatus: currentStatus || null,
      nextStatus: "approved",
    });

    await batch.commit();

    // Finally update custom claims so rule checks see it on next token refresh
    await auth.setCustomUserClaims(applicantUid, {
      ...existingClaims,
      ...claimsPatch,
    });

    return NextResponse.json(
      { success: true, businessId, message: "Approved" },
      { status: 200, headers: cacheOff() }
    );
  } catch (e: any) {
    console.error("[/api/business-applications/[appId]/approve] error", e?.stack || e);
    return NextResponse.json(
      { success: false, message: "Internal server error" },
      { status: 500, headers: cacheOff() }
    );
  }
}
