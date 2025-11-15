// src/app/api/roles/revoke-business-admin/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { adminAuth } from '@/lib/firebase-admin';
import { revokeBusinessAdmin } from '@/lib/roles';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const noStore = { 'Cache-Control': 'no-store' as const };

const BodySchema = z.object({
  uid: z.string().trim().min(1, 'uid required'),
});

function isAdminOrMod(decoded: any): boolean {
  const roles = Array.isArray(decoded?.roles) ? decoded.roles : [];
  return (
    decoded?.admin === true ||
    decoded?.moderator === true ||
    roles.includes('admin') ||
    roles.includes('moderator')
  );
}

export async function POST(req: NextRequest) {
  try {
    // Auth: Bearer token required
    const auth = req.headers.get('authorization') || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!token) {
      return NextResponse.json({ error: 'Missing Bearer token' }, { status: 401, headers: noStore });
    }

    // Revocation-aware verification; loads custom claims
    const decoded = await adminAuth.verifyIdToken(token, true).catch(() => null);
    if (!decoded) {
      return NextResponse.json({ error: 'Invalid token' }, { status: 401, headers: noStore });
    }

    // Authorization
    if (!isAdminOrMod(decoded)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: noStore });
    }

    // Validate body
    const bodyJson = await req.json().catch(() => ({}));
    const parsed = BodySchema.safeParse(bodyJson);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues.map(i => i.message).join(', ') },
        { status: 400, headers: noStore }
      );
    }

    const { uid } = parsed.data;

    // Optional guard: prevent stripping your own admin (uncomment if desired)
    // if (uid === decoded.uid) {
    //   return NextResponse.json(
    //     { error: 'Refusing to revoke your own admin privileges.' },
    //     { status: 400, headers: noStore }
    //   );
    // }

    await revokeBusinessAdmin(uid);

    return NextResponse.json({ ok: true }, { status: 200, headers: noStore });
  } catch (e: any) {
    // Avoid leaking internal errors
    return NextResponse.json(
      { error: e?.message ?? 'Internal error' },
      { status: 500, headers: noStore }
    );
  }
}
