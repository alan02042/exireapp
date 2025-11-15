// src/app/api/business-applications/create/route.ts
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureAdminReady, adminAuth, adminDb } from "@/lib/firebase-admin";
import { FieldValue } from "firebase-admin/firestore";
import { SubmitBusinessApplicationSchema } from "@/features/business-applications/schema";

// ------------------------------------------------------------------
// Config
// ------------------------------------------------------------------
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

function cacheOff() {
  return { 'Cache-Control': 'no-store' as const, Vary: 'Cookie, Authorization' as const };
}

// Cooldown for auto-rejects (ms)
const REJECT_COOLDOWN_MS = 48 * 60 * 60 * 1000; // 48h

// Passing thresholds for auto-decision
const PASS_THRESHOLD = 70;       // >= auto-approve
const REVIEW_THRESHOLD_MIN = 40; // [40, 69] under_review

// ------------------------------------------------------------------
// Auth helpers (same style as other routes)
// ------------------------------------------------------------------
function bearer(req: NextRequest): string | null {
  const m = (req.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i);
  return m?.[1]?.trim() || null;
}

function cookieCandidates(): string[] {
  const explicit = process.env.SESSION_COOKIE_NAME?.trim();
  return explicit ? [explicit, '__Host-session', 'session', '__session'] : ['__Host-session', 'session', '__session'];
}

async function decodeAuth(req: NextRequest): Promise<
  | { uid: string; email?: string; name?: string; picture?: string }
  | null
> {
  // Prefer revocation-aware session cookie
  for (const name of cookieCandidates()) {
    const v = req.cookies.get(name)?.value;
    if (v) {
      try {
        const d = await adminAuth.verifySessionCookie(v, true);
        return { uid: d.uid, email: d.email ?? undefined, name: d.name ?? undefined, picture: d.picture ?? undefined };
      } catch {}
    }
  }
  // Fallback to Bearer ID token
  const tok = bearer(req);
  if (tok) {
    try {
      const d = await adminAuth.verifyIdToken(tok, true);
      return { uid: d.uid, email: d.email ?? undefined, name: d.name ?? undefined, picture: d.picture ?? undefined };
    } catch {}
  }
  return null;
}

// ------------------------------------------------------------------
// Scoring
// Keep this lightweight + explainable; same spirit as the wizard.
// ------------------------------------------------------------------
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

function urlish(v?: string) {
  if (!v) return false;
  const s = v.trim();
  if (!s) return false;
  try {
    const u = new URL(s);
    return !!u.protocol && !!u.host;
  } catch {
    return false;
  }
}

type Check = { key: string; label: string; passed: boolean; weight: number };

function computeChecks(input: z.infer<typeof SubmitBusinessApplicationSchema>): Check[] {
  const domain = emailDomain(input.contactEmail);
  const hasCustomEmail = !!domain && !freeEmailDomains.has(domain);

  const hasWebsite = urlish(input.websiteUrl);
  const socials = (input.socials || []).filter(s => urlish(s.url));
  const hasAnySocial = socials.length > 0;

  return [
    { key: "email_custom_domain", label: "Email uses a custom domain", passed: hasCustomEmail, weight: 20 },
    { key: "website_present",     label: "Website present & valid",    passed: hasWebsite,       weight: 20 },
    { key: "social_presence",     label: "At least one social link",   passed: hasAnySocial,     weight: 20 },
    { key: "address_present",     label: "Business address present",   passed: !!input.address && input.address.trim().length >= 5, weight: 15 },
    { key: "phone_present",       label: "Business phone present",     passed: !!input.contactPhone && input.contactPhone.trim().length >= 7, weight: 10 },
    { key: "business_type",       label: "Business type provided",     passed: !!input.businessType, weight: 15 },
  ];
}

function computeScore(checks: Check[]) {
  const total = checks.reduce((s, c) => s + c.weight, 0) || 1;
  const earned = checks.reduce((s, c) => s + (c.passed ? c.weight : 0), 0);
  const pct = Math.round((earned / total) * 100);
  return { total, earned, pct };
}

function decideStatus(scorePct: number): "passed" | "under_review" | "rejected" {
  if (scorePct >= PASS_THRESHOLD) return "passed";
  if (scorePct >= REVIEW_THRESHOLD_MIN) return "under_review";
  return "rejected";
}

// ------------------------------------------------------------------
// Route
// ------------------------------------------------------------------
export async function POST(req: NextRequest) {
  try {
    await ensureAdminReady();

    // Auth required
    const auth = await decodeAuth(req);
    if (!auth?.uid) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401, headers: cacheOff() });
    }

    // Parse + validate body
    const raw = await req.json().catch(() => ({}));
    const parsed = SubmitBusinessApplicationSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: "Invalid payload", issues: parsed.error.flatten() },
        { status: 400, headers: cacheOff() }
      );
    }
    const body = parsed.data;

    // Compute checks + score + decision
    const checks = computeChecks(body);
    const { pct: score } = computeScore(checks);
    const status = decideStatus(score);

    // Cooldown (only for rejects)
    const cooldownUntil =
      status === "rejected" ? new Date(Date.now() + REJECT_COOLDOWN_MS) : null;

    // Build Firestore doc
    const now = FieldValue.serverTimestamp();
    const doc = {
      // identity
      uid: auth.uid,

      legalName: body.legalName,
      businessType: body.businessType,

      address: body.address,
      websiteUrl: body.websiteUrl ?? null,

      contactEmail: body.contactEmail,
      contactPhone: body.contactPhone,

      socials: (body.socials || []).map((s) => ({ type: s.type, url: s.url })),

      wantsAdvertising: !!body.wantsAdvertising,

      // decision
      status,                       // 'passed' | 'under_review' | 'rejected'
      score,                        // integer 0..100
      checks,                       // explainability
      cooldownUntil: cooldownUntil ? cooldownUntil : null,

      // bookkeeping
      createdAt: now,
      updatedAt: now,
      lastStatusChangeAt: now,

      // legacy aliases (optional, for downstream consumers)
      advertise: !!body.wantsAdvertising,
    };

    // Create /business_applications/{appId}
    const ref = await adminDb.collection("business_applications").add(doc);

    // Optional: side-effects when passed (fast-path)
    // - You might set a capability flag or enqueue a verification email here.
    // (Keeping this route focused; claims updates can be handled by an admin/CF.)

    return NextResponse.json({
      success: true,
      id: ref.id,
      status,
      score,
      cooldownUntil: cooldownUntil ? cooldownUntil.toISOString() : undefined,
    }, { status: 200, headers: cacheOff() });
  } catch (e: any) {
    console.error("[/api/business-applications/create] error", e?.stack || e);
    return NextResponse.json(
      { success: false, message: "Internal server error" },
      { status: 500, headers: cacheOff() }
    );
  }
}
