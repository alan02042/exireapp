// src/app/api/handles/check/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { ensureAdminReady, adminDb } from '@/lib/firebase-admin';
import { HANDLE_REGEX, normalizeHandleInput } from '@/lib/handle';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const noStore = { 'Cache-Control': 'no-store' as const };

export async function GET(req: NextRequest) {
  try {
    await ensureAdminReady();

    const url = new URL(req.url);
    const q = url.searchParams.get('q') ?? '';

    // Normalize (strip '@', trim, remove diacritics/spaces, clamp to 30)
    const candidate = normalizeHandleInput(q);

    // Validate quick fails: length ≥ 3 and matches your allowed pattern
    if (!candidate || candidate.length < 3 || !HANDLE_REGEX.test(candidate)) {
      return NextResponse.json(
        { ok: false, reason: 'invalid', candidate },
        { status: 400, headers: noStore }
      );
    }

    // Exact-match availability
    const doc = await adminDb.collection('handles').doc(candidate).get();
    const available = !doc.exists;

    // If taken, propose a numeric suffix variant (candidate1..candidate999), respecting 30-char cap
    let nextCandidate: string | null = null;
    if (!available) {
      for (let i = 1; i <= 999; i++) {
        const suffix = String(i);
        const head = candidate.slice(0, Math.max(1, 30 - suffix.length));
        const tryHandle = `${head}${suffix}`;
        // Ensure suggestion also matches your regex (e.g., if suffix pushes it out of bounds)
        if (!HANDLE_REGEX.test(tryHandle)) continue;

        const snap = await adminDb.collection('handles').doc(tryHandle).get();
        if (!snap.exists) {
          nextCandidate = tryHandle;
          break;
        }
      }
    }

    return NextResponse.json(
      {
        ok: true,
        available,
        candidate,     // normalized input
        nextCandidate, // null if available or none found
      },
      { status: 200, headers: noStore }
    );
  } catch (e: any) {
    // eslint-disable-next-line no-console
    console.error('[/api/handles/check] error', e);
    return NextResponse.json(
      { ok: false, reason: 'server_error' },
      { status: 500, headers: noStore }
    );
  }
}

// Optional hard block of other methods
export function POST() {
  return NextResponse.json({ ok: false, reason: 'method_not_allowed' }, { status: 405, headers: noStore });
}
