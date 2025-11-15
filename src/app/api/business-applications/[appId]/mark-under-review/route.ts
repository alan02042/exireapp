// src/app/api/business-applications/[appId]/mark-under-review/route.ts
import { NextRequest, NextResponse } from "next/server";
import { ensureAdminReady, adminAuth, adminDb } from "@/lib/firebase-admin";
import { FieldValue } from "firebase-admin/firestore";

/** Next config */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

function cacheOff() {
  return { 'Cache-Control': 'no-store' as const, Vary: 'Cookie, Authorization' as const };
}

/* ------------------------- auth helpers ------------------------- */

function bearer(req: NextRequest): string | null {
  const m = (req.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i);
  return m?.[1]?.trim() || null;
}

type Caller = { uid: string; roles: string[] };

function cookieCandidates(): string[] {
  const explicit = process.env.SESSION_COOKIE_NAME?.trim();
  return explicit ? [explicit, '__Host-session', 'session', '__session'] : ['__Host-session', 'session', '__session'];
}

async function decodeCaller(req: NextRequest): Promise<Caller | null> {
  // Prefer revocation-aware session cookie
  for (const name of cookieCandidates()) {
    const v = req.cookies.get(name)?.value;
    if (v) {
      try {
        const d = await adminAuth.verifySessionCookie(v, true);
        const roles = (((d as any).roles as string[]) ?? []).filter(Boolean);
        return { uid: d.uid, roles };
      } catch {}
    }
  }
  // Fallback to ID token
  const tok = bearer(req);
  if (tok) {
    try {
      const d = await adminAuth.verifyIdToken(tok, true);
      const roles = (((d as any).roles as string[]) ?? []).filter(Boolean);
      return { uid: d.uid, roles };
    } catch {}
  }
  return null;
}

function isAdmin(caller: Caller | null): boolean {
  return !!caller && Array.isArray(caller.roles) && caller.roles.includes("admin");
}

/* --------------------------- route ----------------------------- */

export async function POST(req: NextRequest, { params }: { params: { appId: string } }) {
  try {
    await ensureAdminReady();

    const caller = await decodeCaller(req);
    if (!caller) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401, headers: cacheOff() });
    }

    const appId = params.appId?.trim();
    if (!appId) {
      return NextResponse.json({ success: false, message: "Missing appId" }, { status: 400, headers: cacheOff() });
    }

    const appRef = adminDb.collection("business_applications").doc(appId);
    const appSnap = await appRef.get();
    if (!appSnap.exists) {
      return NextResponse.json({ success: false, message: "Application not found" }, { status: 404, headers: cacheOff() });
    }

    const app = appSnap.data() || {};
    const applicantUid: string | undefined = app.uid;
    if (!applicantUid) {
      return NextResponse.json(
        { success: false, message: "Application missing applicant uid" },
        { status: 422, headers: cacheOff() }
      );
    }

    // Only the owner (applicant) or an admin can escalate to under_review
    const callerOwnsApp = caller.uid === applicantUid;
    if (!callerOwnsApp && !isAdmin(caller)) {
      return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403, headers: cacheOff() });
    }

    // If it's already under_review, just acknowledge (idempotent)
    const currentStatus = String(app.status || "").toLowerCase();
    if (currentStatus === "under_review") {
      return NextResponse.json(
        { success: true, status: "under_review", message: "Already under review" },
        { status: 200, headers: cacheOff() }
      );
    }

    // Allowed transitions: from 'rejected'/'failed'/'submitted'/'passed' → 'under_review'
    // (We’re generous here since the action is a manual escalation.)
    const now = FieldValue.serverTimestamp();

    const batch = adminDb.batch();

    // Update application
    batch.update(appRef, {
      status: "under_review",
      manuallyEscalated: true,
      updatedAt: now,
      lastStatusChangeAt: now,
      // Clear cooldown if present so the UI won't block resubmission visibility
      cooldownUntil: FieldValue.delete(),
    });

    // Audit trail
    const auditRef = adminDb.collection("business_application_audits").doc();
    batch.set(auditRef, {
      appId,
      action: "mark_under_review",
      actorUid: caller.uid,
      actorIsAdmin: isAdmin(caller),
      previousStatus: currentStatus || null,
      nextStatus: "under_review",
      createdAt: now,
    });

    await batch.commit();

    return NextResponse.json(
      { success: true, status: "under_review" },
      { status: 200, headers: cacheOff() }
    );
  } catch (e: any) {
    console.error("[/api/business-applications/[appId]/mark-under-review] error", e?.stack || e);
    return NextResponse.json(
      { success: false, message: "Internal server error" },
      { status: 500, headers: cacheOff() }
    );
  }
}
