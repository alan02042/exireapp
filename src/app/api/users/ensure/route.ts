// src/app/api/users/ensure/route.ts
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { adminAuth, adminDb, ensureAdminReady } from "@/lib/firebase-admin";
import { FieldValue } from "firebase-admin/firestore";
import { USER_PROFILE_COLLECTION } from "@/lib/constants";

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const baseHeaders = {
  "Cache-Control": "no-store",
  Vary: "Cookie, Authorization",
} as const;

/** Keep cookie names consistent with the rest of /api/auth/* */
function cookieCandidates(): string[] {
  const explicit = process.env.SESSION_COOKIE_NAME?.trim();
  // prefer explicit if set, then __Host-session (host-only), then plain 'session'
  return explicit
  ? [explicit, "__Host-session", "session", "__session"]
  : ["__Host-session", "session", "__session"];
}

function bearer(req: NextRequest): string | null {
  const m = (req.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i);
  return m?.[1]?.trim() || null;
}

/** Try session cookie first (revocation-aware), then Bearer ID token (revocation-aware). */
async function decodeAuth(
  req: NextRequest
): Promise<{ id: string; email?: string; name?: string; picture?: string } | null> {
  // 1) Session cookie
  for (const name of cookieCandidates()) {
    const v = cookies().get(name)?.value;
    if (!v) continue;
    try {
      const d = await adminAuth.verifySessionCookie(v, true);
      return {
        id: d.uid,
        email: d.email ?? undefined,
        name: (d as any).name ?? undefined,
        picture: (d as any).picture ?? undefined,
      };
    } catch {
      /* try next */
    }
  }

  // 2) Bearer ID token
  const tok = bearer(req);
  if (tok) {
    try {
      const d = await adminAuth.verifyIdToken(tok, true);
      return {
        id: d.uid,
        email: d.email ?? undefined,
        name: (d as any).name ?? undefined,
        picture: (d as any).picture ?? undefined,
      };
    } catch {
      /* fall through */
    }
  }

  return null;
}

export async function POST(req: NextRequest) {
  try {
    await ensureAdminReady();
    if (!adminAuth || !adminDb) {
      return NextResponse.json(
        { success: false, message: "Firebase Admin SDK not initialized." },
        { status: 500, headers: baseHeaders }
      );
    }

    const col = USER_PROFILE_COLLECTION || 'users';

    const claims = await decodeAuth(req);
    if (!claims) {
      return NextResponse.json(
        { success: false, message: "No valid auth found (session or bearer token)." },
        { status: 401, headers: baseHeaders }
      );
    }

    const { id, email, name, picture } = claims;
    const ref = adminDb.collection(col).doc(id);
    const snap = await ref.get();

    if (!snap.exists) {
      await ref.set(
        {
          // identifiers (uid kept for legacy callers)
          id,
          uid: id,

          // basics
          email: email ?? null,
          name: name ?? "",

          // images
          avatarUrl: picture ?? null,
          photoURL: picture ?? null,

          // default structure (keeps shape consistent with other creators)
          bio: null,
          interests: [],
          socialLinks: { instagram: null, facebook: null, x: null, linkedin: null },
          location: null,
          city: null,
          state: null,
          country: null,
          dateOfBirth: null,

          role: "user",
          isBusiness: false,
          businessVerified: false,
          pinnedWallSlugs: [],
          followedWallSlugs: [],
          claimsVersion: 0,

          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: false }
      );
    } else {
      await ref.update({ updatedAt: FieldValue.serverTimestamp() });
    }

    return NextResponse.json({ success: true, id }, { status: 200, headers: baseHeaders });
  } catch (e: any) {
    console.error("[/api/users/ensure] error:", e?.stack || e);
    // Map common auth errors to 401; keep others as 500
    const authCodes = new Set([
      "auth/argument-error",
      "auth/invalid-cookie",
      "auth/session-cookie-revoked",
      "auth/session-cookie-expired",
      "auth/invalid-id-token",
      "auth/id-token-revoked",
    ]);
    const status = authCodes.has(e?.code) ? 401 : 500;
    return NextResponse.json(
      { success: false, message: e?.message || "Internal error" },
      { status, headers: baseHeaders }
    );
  }
}
