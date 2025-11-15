// src/app/api/events/preflight/route.ts
import { NextRequest, NextResponse } from "next/server";
import { ensureAdminReady, adminAuth } from "@/lib/firebase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

function cacheOff() {
  return {
    "Cache-Control": "no-store" as const,
    Vary: "Cookie, Authorization" as const,
  };
}

function bearer(req: NextRequest) {
  const m = (req.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i);
  return m?.[1]?.trim() || null;
}

function cookieCandidates(): string[] {
  const explicit = process.env.SESSION_COOKIE_NAME?.trim();
  return explicit
    ? [explicit, "__Host-session", "session", "__session"]
    : ["__Host-session", "session", "__session"];
}

async function decodeToken(req: NextRequest) {
  // 1) Prefer revocation-aware session cookie
  for (const name of cookieCandidates()) {
    const v = req.cookies.get(name)?.value;
    if (!v) continue;
    try {
      return await adminAuth.verifySessionCookie(v, true);
    } catch { /* fall through */ }
  }
  // 2) Fallback to Bearer ID token
  const tok = bearer(req);
  if (tok) {
    try {
      return await adminAuth.verifyIdToken(tok, true);
    } catch { /* no-op */ }
  }
  return null;
}

export async function GET(req: NextRequest) {
  try {
    await ensureAdminReady();

    const decoded = await decodeToken(req);
    if (!decoded) {
      return NextResponse.json(
        { allowed: false, reason: "Missing or invalid token." },
        { status: 401, headers: cacheOff() }
      );
    }

    // Normalize claims (support both modern + legacy shapes)
    const rolesArr: string[] = Array.isArray(decoded.roles) ? decoded.roles : [];
    const roleStr = typeof decoded.role === "string" ? decoded.role : undefined;

    const isBusiness =
      decoded.isBusiness === true ||
      rolesArr.includes("business") ||
      roleStr === "business" ||
      roleStr === "businessVerified";

    const businessAdmin = decoded.businessAdmin === true || rolesArr.includes("business-admin");
    const businessVerified = decoded.businessVerified === true || roleStr === "businessVerified";

    // Optional granular capability object
    const capabilities =
      decoded.capabilities && typeof decoded.capabilities === "object"
        ? decoded.capabilities
        : {};

    const canPostEventsCap =
      capabilities.canPostEvents === true ||
      rolesArr.includes("businessVerified"); // tolerate legacy role signal

    // Align with /events/create policy:
    // allowed if: businessVerified OR canPostEvents capability OR businessAdmin
    const allowed = Boolean(businessVerified || canPostEventsCap || businessAdmin);

    const reason = allowed
      ? "Eligible to post events."
      : isBusiness
        ? "Business account requires verification or permissions to post."
        : "Only business accounts can post events.";

    return NextResponse.json(
      {
        allowed,
        isBusiness,
        businessAdmin,
        businessVerified,
        canPostEvents: !!canPostEventsCap,
        reason,
      },
      { status: 200, headers: cacheOff() }
    );
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error("[events.preflight] error", e);
    return NextResponse.json(
      { allowed: false, reason: "Preflight failed." },
      { status: 500, headers: cacheOff() }
    );
  }
}
