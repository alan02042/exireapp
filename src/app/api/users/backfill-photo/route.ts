// src/app/api/users/backfill-photo/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import { USER_PROFILE_COLLECTION } from '@/lib/constants';
import { FieldValue } from 'firebase-admin/firestore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const noStore = {
  'Cache-Control': 'no-store',
  Vary: 'Cookie, Authorization',
} as const;

function bearer(req: NextRequest): string | null {
  const authz = req.headers.get('authorization') || '';
  const m = authz.match(/^Bearer\s+(.+)$/i);
  return m?.[1]?.trim() || null;
}

function cookieCandidates(): string[] {
  const explicit = process.env.SESSION_COOKIE_NAME?.trim();
  return explicit
    ? [explicit, '__Host-session', 'session', '__session']
    : ['__Host-session', 'session', '__session'];
}

async function resolveUid(
  req: NextRequest,
  adminAuth: ReturnType<typeof getFirebaseAdmin>['adminAuth']
): Promise<string | null> {
  // 1) Try known session cookie names
  for (const name of cookieCandidates()) {
    const v = cookies().get(name)?.value;
    if (!v) continue;
    try {
      const decoded = await adminAuth.verifySessionCookie(v, true);
      return decoded.uid;
    } catch {
      /* fall through */
    }
  }

  // 2) Bearer Firebase ID token
  const tok = bearer(req);
  if (tok) {
    try {
      const decoded = await adminAuth.verifyIdToken(tok, true);
      return decoded.uid;
    } catch {
      /* fall through */
    }
  }
  return null;
}

function isHttpUrl(s: string): boolean {
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export async function POST(req: NextRequest) {
  try {
    await ensureAdminReady();
    const { adminDb, adminAuth } = getFirebaseAdmin();

    const uid = await resolveUid(req, adminAuth);
    if (!uid) {
      return NextResponse.json(
        { ok: false, message: 'Unauthorized' },
        { status: 401, headers: noStore }
      );
    }

    const col = USER_PROFILE_COLLECTION || 'users';

    const body = await req.json().catch(() => ({}));
    const photoURL = typeof body?.photoURL === 'string' ? body.photoURL.trim() : '';

    if (!photoURL) {
      return NextResponse.json(
        { ok: false, message: 'photoURL required' },
        { status: 400, headers: noStore }
      );
    }
    if (!isHttpUrl(photoURL)) {
      return NextResponse.json(
        { ok: false, message: 'photoURL must be http(s) URL' },
        { status: 400, headers: noStore }
      );
    }

    // Upsert with merge to avoid failures if the user doc isn't created yet.
    await adminDb
      .collection(col)
      .doc(uid)
      .set(
        {
          avatarUrl: photoURL, // keep avatarUrl and photoURL in sync
          photoURL,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

    return NextResponse.json({ ok: true }, { status: 200, headers: noStore });
  } catch (e: any) {
    console.error('[backfill-photo] error', e);
    const status =
      e?.code === 'auth/invalid-id-token' || e?.code === 'auth/argument-error' ? 401 : 500;
    return NextResponse.json(
      { ok: false, message: status === 401 ? 'Unauthorized' : 'Internal error' },
      { status, headers: noStore }
    );
  }
}
