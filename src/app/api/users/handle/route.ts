// src/app/api/users/handle/route.ts
import { NextResponse, type NextRequest } from "next/server";
import { adminDb, ensureAdminReady } from "@/lib/firebase-admin";
import { HANDLE_REGEX, normalizeHandleInput } from "@/lib/handle";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const HANDLES_COLLECTION = "handles";
const NO_STORE = { "Cache-Control": "no-store" } as const;

export async function GET(request: NextRequest) {
  try {
    // Fail fast if Firestore unreachable
    await ensureAdminReady();

    if (!adminDb) {
      return NextResponse.json(
        { ok: false, message: "Firebase Admin not initialized." },
        { status: 500, headers: NO_STORE }
      );
    }

    const raw = new URL(request.url).searchParams.get("handle") ?? "";
    const handle = normalizeHandleInput(raw);
    const valid = HANDLE_REGEX.test(handle);

    // Prefer 200 with valid:false so the client can display errors without a network error
    if (!valid) {
      return NextResponse.json(
        { ok: true, valid: false, available: false, handle },
        { status: 200, headers: NO_STORE }
      );
    }

    const exists = (await adminDb.collection(HANDLES_COLLECTION).doc(handle).get()).exists;

    // Optional suggestion search (batched for perf)
    let suggestion: string | undefined;
    if (exists) {
      const MAX = 200;
      const BATCH = 10;
      for (let start = 1; start <= MAX; start += BATCH) {
        const candidates = Array.from(
          { length: Math.min(BATCH, MAX - start + 1) },
          (_, i) => `${handle}${start + i}`
        ).filter(c => HANDLE_REGEX.test(c));

        if (candidates.length === 0) continue;

        const snaps = await Promise.all(
          candidates.map(c => adminDb.collection(HANDLES_COLLECTION).doc(c).get())
        );
        const idx = snaps.findIndex(s => !s.exists);
        if (idx !== -1) {
          suggestion = candidates[idx];
          break;
        }
      }
    }

    return NextResponse.json(
      {
        ok: true,
        valid: true,
        available: !exists,
        handle, // normalized (no '@')
        ...(suggestion ? { suggestion } : {}),
      },
      { status: 200, headers: NO_STORE }
    );
  } catch (e: any) {
    console.error("[/api/users/handle] error:", e?.stack || e);
    return NextResponse.json(
      {
        ok: false,
        message: e?.message || "Internal error",
        code: e?.code || "unknown",
        raw: String(e),
      },
      { status: 500, headers: NO_STORE }
    );
  }
}
