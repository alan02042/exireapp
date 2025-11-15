// src/app/api/squads/[groupId]/route.ts
import { NextRequest } from 'next/server';
import { revalidatePath } from 'next/cache';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import type { Group } from '@/types/group';
import { getGroup, updateGroup, deleteGroup } from '@/services/group-service';
import { adminAuth } from '@/lib/firebase-admin';
import { cookies } from 'next/headers';
import { safeJson } from '@/lib/safe-json';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const noStore = { 'Cache-Control': 'no-store' as const };

// Resolve current user id (ID-first)
async function resolveUserId(req: NextRequest): Promise<string | null> {
  // 1) Firebase session cookie
  const sessionCookie = cookies().get('session')?.value;
  if (sessionCookie) {
    try {
      const decoded = await adminAuth.verifySessionCookie(sessionCookie, true);
      return decoded.uid;
    } catch {}
  }

  // 2) Bearer Firebase ID token
  const authz = req.headers.get('authorization') || '';
  const m = authz.match(/^Bearer\s+(.+)$/i);
  if (m?.[1]) {
    try {
      const decoded = await adminAuth.verifyIdToken(m[1], true);
      return decoded.uid;
    } catch {}
  }

  // 3) next-auth fallback (if still in use)
  try {
    const session = await getServerSession(authOptions);
    const id = (session as any)?.user?.id as string | undefined;
    if (id) return id;
  } catch {}

  return null;
}

// ─────────────────────────────────────────────
// GET /api/squads/[groupId]
// ─────────────────────────────────────────────
export async function GET(
  _request: NextRequest,
  { params }: { params: { groupId: string } }
) {
  const { groupId } = params;
  if (!groupId) {
    return safeJson({ message: 'Group ID is required.' }, { status: 400, headers: noStore });
  }

  try {
    const group = await getGroup(groupId);
    if (!group) {
      return safeJson({ message: 'Group not found.' }, { status: 404, headers: noStore });
    }
    return safeJson(group, { status: 200, headers: noStore });
  } catch (error) {
    console.error(`[GET] /squads/${groupId} → Error:`, error);
    return safeJson({ message: 'Internal server error.' }, { status: 500, headers: noStore });
  }
}

// ─────────────────────────────────────────────
// PUT /api/squads/[groupId]
// ─────────────────────────────────────────────
export async function PUT(
  request: NextRequest,
  { params }: { params: { groupId: string } }
) {
  const { groupId } = params;
  if (!groupId) {
    return safeJson({ message: 'Group ID is required.' }, { status: 400, headers: noStore });
  }

  const id = await resolveUserId(request);
  if (!id) {
    return safeJson({ message: 'Unauthorized.' }, { status: 401, headers: noStore });
  }

  try {
    const existing = await getGroup(groupId);
    if (!existing) {
      return safeJson({ message: 'Group not found.' }, { status: 404, headers: noStore });
    }
    if (existing.organizerId !== id) {
      return safeJson(
        { message: 'Forbidden. Only the organizer can update this group.' },
        { status: 403, headers: noStore }
      );
    }

    // Allow partial updates; service handles validation + moderation
    const updates: Partial<Group> = await request.json().catch(() => ({}));
    const result = await updateGroup(groupId, updates, id);

    if (result.success) {
      try {
        revalidatePath(`/manage/${groupId}/edit`);
        revalidatePath(`/squads/${groupId}`);
      } catch {}
      return safeJson(
        { success: true, message: 'Group updated successfully.' },
        { status: 200, headers: noStore }
      );
    }
    return safeJson(
      { success: false, message: result.message ?? 'Failed to update group.' },
      { status: 400, headers: noStore }
    );
  } catch (error) {
    console.error(`[PUT] /squads/${groupId} → Error:`, error);
    return safeJson({ success: false, message: 'Internal server error.' }, { status: 500, headers: noStore });
  }
}

// ─────────────────────────────────────────────
// DELETE /api/squads/[groupId]
// ─────────────────────────────────────────────
export async function DELETE(
  request: NextRequest,
  { params }: { params: { groupId: string } }
) {
  const { groupId } = params;
  if (!groupId) {
    return safeJson({ message: 'Group ID is required.' }, { status: 400, headers: noStore });
  }

  const id = await resolveUserId(request);
  if (!id) {
    return safeJson({ message: 'Unauthorized. Missing/invalid auth.' }, { status: 401, headers: noStore });
  }

  try {
    const existing = await getGroup(groupId);
    if (!existing) {
      return safeJson({ message: 'Group not found.' }, { status: 404, headers: noStore });
    }
    if (existing.organizerId !== id) {
      return safeJson(
        { message: 'Forbidden. Only the organizer can delete this group.' },
        { status: 403, headers: noStore }
      );
    }

    const result = await deleteGroup(groupId);
    if (result.success) {
      try { revalidatePath('/manage'); } catch {}
      return safeJson(
        { success: true, message: 'Group deleted successfully.' },
        { status: 200, headers: noStore }
      );
    }
    return safeJson(
      { success: false, message: result.message ?? 'Failed to delete group.' },
      { status: 400, headers: noStore }
    );
  } catch (error) {
    console.error(`[DELETE] /squads/${groupId} → Error:`, error);
    return safeJson({ success: false, message: 'Internal server error.' }, { status: 500, headers: noStore });
  }
}
