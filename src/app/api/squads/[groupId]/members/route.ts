// src/app/api/squads/[groupId]/members/route.ts
import { NextRequest } from 'next/server';
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import {
  addMember,
  removeMember,
  transferHostRole,
  declineJoinRequest,
} from '@/services/group-service';
import { revalidatePath } from 'next/cache';
import { safeJson } from '@/lib/safe-json';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

type Action = 'add' | 'remove' | 'transfer_host' | 'decline';
type Body = { action?: Action; memberId?: string };

const noStore = { 'Cache-Control': 'no-store' as const };

function bearer(req: NextRequest): string | null {
  const authz = req.headers.get('authorization') || '';
  const m = authz.match(/^Bearer\s+(.+)$/i);
  return m?.[1]?.trim() || null;
}

async function resolveCallerId(
  req: NextRequest,
  adminAuth: ReturnType<typeof getFirebaseAdmin>['adminAuth']
): Promise<string | null> {
  // Prefer revocation-aware ID token (bearer)
  const tok = bearer(req);
  if (tok) {
    try {
      const d = await adminAuth.verifyIdToken(tok, true);
      return d.uid;
    } catch {
      // fall through
    }
  }
  // (If you also use session cookies elsewhere, you can add that fallback here)
  return null;
}

export async function POST(
  request: NextRequest,
  { params }: { params: { groupId: string } }
) {
  try {
    await ensureAdminReady();
    const { adminDb, adminAuth } = getFirebaseAdmin();

    const groupId = params?.groupId;
    if (!groupId) {
      return safeJson(
        { message: 'Group ID is required.' },
        { status: 400, headers: noStore }
      );
    }

    const callerId = await resolveCallerId(request, adminAuth);
    if (!callerId) {
      return safeJson(
        { message: 'Unauthorized' },
        { status: 401, headers: noStore }
      );
    }

    // Parse body
    const body = (await request.json().catch(() => ({}))) as Body;
    const action = body.action;
    const memberId = (body.memberId || '').trim();

    if (!action || !memberId) {
      return safeJson(
        { message: 'Missing required fields.' },
        { status: 400, headers: noStore }
      );
    }

    // Load group & verify organizer (tolerate alt owner field names)
    const groupRef = adminDb.collection('groups').doc(groupId);
    const groupSnap = await groupRef.get();
    if (!groupSnap.exists) {
      return safeJson(
        { message: 'Group not found' },
        { status: 404, headers: noStore }
      );
    }

    const g = groupSnap.data() as any;
    const organizerId =
      g?.organizerId ??
      g?.hostId ??
      g?.ownerId ??
      g?.createdBy ??
      null;

    if (!organizerId || organizerId !== callerId) {
      return safeJson(
        { message: 'Forbidden: Not the group organizer' },
        { status: 403, headers: noStore }
      );
    }

    // Execute action
    let result:
      | Awaited<ReturnType<typeof addMember>>
      | Awaited<ReturnType<typeof removeMember>>
      | Awaited<ReturnType<typeof transferHostRole>>
      | Awaited<ReturnType<typeof declineJoinRequest>>;

    switch (action) {
      case 'add': {
        result = await addMember(groupId, memberId);

        // audit log (best-effort)
        try {
          await groupRef.collection('logs').add({
            action: 'join_approved',
            targetUserId: memberId,
            performedBy: callerId,
            timestamp: FieldValue.serverTimestamp(),
          });
        } catch {
          // ignore log failures
        }
        break;
      }

      case 'remove': {
        result = await removeMember(groupId, memberId);
        // optional: log removal
        try {
          await groupRef.collection('logs').add({
            action: 'member_removed',
            targetUserId: memberId,
            performedBy: callerId,
            timestamp: FieldValue.serverTimestamp(),
          });
        } catch {
          // ignore log failures
        }
        break;
      }

      case 'transfer_host': {
        // caller is current host
        result = await transferHostRole(groupId, callerId, memberId);
        try {
          await groupRef.collection('logs').add({
            action: 'host_transferred',
            fromUserId: callerId,
            toUserId: memberId,
            timestamp: FieldValue.serverTimestamp(),
          });
        } catch {
          // ignore log failures
        }
        break;
      }

      case 'decline': {
        result = await declineJoinRequest(groupId, callerId, memberId);
        try {
          await groupRef.collection('logs').add({
            action: 'join_declined',
            targetUserId: memberId,
            performedBy: callerId,
            timestamp: FieldValue.serverTimestamp(),
          });
        } catch {
          // ignore log failures
        }
        break;
      }

      default:
        return safeJson(
          { message: 'Invalid action.' },
          { status: 400, headers: noStore }
        );
    }

    // Revalidate relevant paths (best-effort; non-blocking is fine)
    try {
      revalidatePath(`/manage/${groupId}/edit`);
      revalidatePath(`/squads/${groupId}`);
    } catch {
      // ignore revalidation failures
    }

    const status = result?.success ? 200 : (result as any)?.statusCode || 500;
    return safeJson(result, { status, headers: noStore });
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(
      `Error performing member action for group ${params.groupId}:`,
      error
    );
    return safeJson(
      { message: 'Internal server error.' },
      { status: 500, headers: noStore }
    );
  }
}
