// src/app/api/squads/create/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { parseISO, isValid as isValidDate } from 'date-fns';
import { FieldValue } from 'firebase-admin/firestore';
import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import { Buffer } from 'node:buffer';
import { uploadImage, type UploadImagePayload } from '@/services/storage-service';
import { createGroupWithValidation } from '@/services/group-service';
import { getUserProfile } from '@/services/user-service';
import type { Group } from '@/types/group';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const noStore = { 'Cache-Control': 'no-store', Vary: 'Cookie' } as const;

function bearer(req: NextRequest): string | null {
  const authz = req.headers.get('authorization') || '';
  const m = authz.match(/^Bearer\s+(.+)$/i);
  return m?.[1]?.trim() || null;
}

async function resolveId(
  req: NextRequest,
  adminAuth: ReturnType<typeof getFirebaseAdmin>['adminAuth']
): Promise<string | null> {
  // 1) Firebase session cookie
  const session = cookies().get('session')?.value;
  if (session) {
    try {
      const decoded = await adminAuth.verifySessionCookie(session, true);
      return decoded.uid;
    } catch {
      // fall through to bearer
    }
  }
  // 2) Bearer Firebase ID token
  const tok = bearer(req);
  if (tok) {
    try {
      const decoded = await adminAuth.verifyIdToken(tok, true);
      return decoded.uid;
    } catch {
      // ignore and return null below
    }
  }
  return null;
}

// small helpers
const clamp = (s: unknown, max: number) =>
  typeof s === 'string' ? s.slice(0, max) : '';

const toInt = (s: string, def = 10, min = 1, max = 200) => {
  const n = Number.parseInt(s, 10);
  if (!Number.isFinite(n)) return def;
  return Math.min(Math.max(n, min), max);
};

export async function POST(req: NextRequest) {
  try {
    await ensureAdminReady();
    const { adminDb, adminAuth } = getFirebaseAdmin();

    // ——— Auth (ID-first) ———
    const id = await resolveId(req, adminAuth);
    if (!id) {
      return NextResponse.json(
        { success: false, message: 'Missing or invalid auth' },
        { status: 401, headers: noStore }
      );
    }

    const userProfile = await getUserProfile(id).catch(() => null);
    const organizerName = (userProfile?.name || 'Anonymous').slice(0, 80);

    // ——— Parse multipart form ———
    const formData = await req.formData();

    const name = clamp(formData.get('name'), 120).trim();
    const description = clamp(formData.get('description'), 2000).trim();
    const activityType = clamp(formData.get('activityType'), 60).trim();
    const associatedWall = clamp(formData.get('associatedWall'), 100).trim();
    const location = clamp(formData.get('location'), 200).trim();
    const city = clamp(formData.get('city'), 80).trim();
    const state = clamp(formData.get('state'), 80).trim();

    const maxParticipantsRaw = String(formData.get('maxParticipants') ?? '');
    const maxParticipants = toInt(maxParticipantsRaw, 10, 1, 500);

    const isRecurring = String(formData.get('isRecurring')) === 'true';
    const groupType: 'squad' | 'venture' = isRecurring ? 'squad' : 'venture';

    // Create the doc ref early (use id for storage path)
    const newGroupRef = adminDb.collection('groups').doc();
    const groupId = newGroupRef.id;

    const eventDateRaw = (formData.get('eventDate') as string) || null;
    const eventTime = (formData.get('eventTime') as string) || null;

    const imageFile = (formData.get('imageFile') as File | null) || null;
    const fromEvent = (formData.get('fromEvent') as string) || null;

    // ——— Optional image upload ———
    let imageUrl: string | undefined;
    if (imageFile) {
      const validTypes = ['image/jpeg', 'image/png', 'image/webp'];
      if (!validTypes.includes(imageFile.type)) {
        return NextResponse.json(
          { success: false, message: 'Unsupported image format.' },
          { status: 400, headers: noStore }
        );
      }
      if (imageFile.size > 5 * 1024 * 1024) {
        return NextResponse.json(
          { success: false, message: 'Image too large (max 5MB).' },
          { status: 400, headers: noStore }
        );
      }
      try {
        const arrayBuf = await imageFile.arrayBuffer();
        const payload: UploadImagePayload = {
          fileData: Buffer.from(arrayBuf), // Node runtime OK
          fileName: imageFile.name || `squad-${Date.now()}`,
          contentType: imageFile.type || 'application/octet-stream',
          destinationPath: `group_images/squads/${id}/${Date.now()}-${
            imageFile.name || 'upload'
          }`,
        };

        imageUrl = await uploadImage(payload);
      } catch (e: any) {
        return NextResponse.json(
          {
            success: false,
            message: e?.message || 'Failed to upload image.',
          },
          { status: 400, headers: noStore }
        );
      }
    }

    // ——— Type-narrowed recurrence fields ———
    const FREQ = ['daily', 'weekly', 'monthly'] as const;
    type Frequency = (typeof FREQ)[number];
    const DAYS = [
      'monday',
      'tuesday',
      'wednesday',
      'thursday',
      'friday',
      'saturday',
      'sunday',
    ] as const;
    type DayOfWeek = (typeof DAYS)[number];

    const rawFrequency = (formData.get('frequency') as string) || null;
    const rawDayOfWeek = (formData.get('dayOfWeek') as string) || null;
    const rawSuggestedTime = (formData.get('suggestedTime') as string) || null;

    const frequency: Frequency | undefined =
      rawFrequency && (FREQ as readonly string[]).includes(rawFrequency)
        ? (rawFrequency as Frequency)
        : undefined;

    const dayOfWeek: DayOfWeek | undefined =
      rawDayOfWeek && (DAYS as readonly string[]).includes(rawDayOfWeek)
        ? (rawDayOfWeek as DayOfWeek)
        : undefined;

    const suggestedTime = rawSuggestedTime ?? undefined;

    // ——— Base group fields ———
    const base: Partial<Group> = {
      id: groupId,
      organizerId: id,
      organizerName,
      name,
      description,
      imageUrl: imageUrl || '',
      // Keep both for now if your UI still reads `members`; service can normalize to `participantIds`.
      members: [id],
      participantIds: [id],
      memberCount: 1,
      pendingRequests: [],
      isPrivate: true,
      category: 'general',
      groupType,
      activityType,
      associatedWall,
      location,
      city,
      state,
      maxParticipants,
      isRecurring,
      createdAt: FieldValue.serverTimestamp() as any,
      updatedAt: FieldValue.serverTimestamp() as any,
    };

    const squadFields: Partial<Group> = isRecurring
      ? { frequency, dayOfWeek, suggestedTime, approved: false }
      : {};

    const ventureFields: Partial<Group> = !isRecurring
      ? (() => {
          if (!eventDateRaw) return {};
          const parsed = parseISO(eventDateRaw);
          if (!isValidDate(parsed)) return {};
          return { eventDate: parsed, eventTime: eventTime || undefined };
        })()
      : {};

    const extra: Partial<Group> = fromEvent ? { fromEvent } : {};

    const clean = <T extends Record<string, unknown>>(obj: T): T =>
      Object.fromEntries(
        Object.entries(obj).filter(([, v]) => v !== undefined)
      ) as T;

    const newGroup = clean({
      ...base,
      ...squadFields,
      ...ventureFields,
      ...extra,
    }) as Group;

    // ——— Validate & persist via service ———
    const result = await createGroupWithValidation(id, newGroup);
    if (!result.success) {
      return NextResponse.json(
        {
          success: false,
          errors: result.errors || [],
          message: result.message || 'Failed to create group.',
        },
        { status: 400, headers: noStore }
      );
    }

    return NextResponse.json(
      { success: true, groupId: result.groupId },
      { status: 201, headers: noStore }
    );
  } catch (error: any) {
    console.error('API Error creating group:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Internal server error.' },
      { status: 500, headers: noStore }
    );
  }
}
