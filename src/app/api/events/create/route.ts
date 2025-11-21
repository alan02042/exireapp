// src/app/api/events/create/route.ts
import type { Claims as AuthClaims } from '@/lib/auth-claims';
import { canPostEvents, canCreateSponsored } from '@/lib/auth-claims';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getFirebaseAdmin, ensureAdminReady } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { getUserProfile } from '@/services/user-service';
import { moderateText } from '@/services/content-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

function cacheOff() {
  return { 'Cache-Control': 'no-store' as const, Vary: 'Authorization' as const };
}

/* ----------------------------- helpers ---------------------------------- */

function bearer(req: NextRequest): string | null {
  const a = req.headers.get('authorization') || '';
  return a.startsWith('Bearer ') ? a.slice(7) : null;
}

type Claims = {
  uid: string;
  roles?: string[]; // e.g. ['admin', 'business']
  capabilities?: {
    canPostEvents?: boolean;
    canCreateSponsoredPosts?: boolean; // ✅ canonical raw key
  };
  businessVerified?: boolean;
  role?: AuthClaims['role']; // 'user' | 'business' | 'business-admin' | 'businessVerified' | undefined
};

function asRole(value: unknown): AuthClaims['role'] | undefined {
  return value === 'user' ||
    value === 'business' ||
    value === 'business-admin' ||
    value === 'businessVerified'
    ? value
    : undefined;
}

function extractClaims(raw: any): Claims {
  return {
    uid: raw?.uid,
    roles: Array.isArray(raw?.roles) ? raw.roles : undefined,
    capabilities:
      raw?.capabilities && typeof raw.capabilities === 'object'
        ? {
            canPostEvents: !!raw.capabilities.canPostEvents,
            canCreateSponsoredPosts: !!raw.capabilities.canCreateSponsoredPosts,
          }
        : undefined,
    businessVerified: raw?.businessVerified === true,
    role: asRole(raw?.role),
  };
}

function httpsify(url?: string | null): string | null {
  if (!url) return null;
  try {
    return url.startsWith('http://') || url.startsWith('https://') ? url : `https://${url}`;
  } catch {
    return null;
  }
}

/* ----------------------------- validation -------------------------------- */

const socialTypeEnum = z.enum([
  'google',
  'facebook',
  'instagram',
  'linkedin',
  'tiktok',
  'youtube',
  'x',
]);

const socialLink = z.object({
  type: socialTypeEnum,
  url: z.string().url().max(500),
});

const createEventSchema = z.object({
  // server derives businessId from token.uid
  name: z.string().trim().min(3).max(120),
  description: z.string().trim().min(20).max(2000),

  // when & where
  eventDate: z.string().trim().min(4).max(30),
  eventTime: z.string().trim().min(1).max(20).optional(),
  location: z.string().trim().min(3).max(200),
  city: z.string().trim().min(1).max(100).optional(),
  state: z.string().trim().min(1).max(100).optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),

  // media
  imageUrl: z.string().url().max(2000),

  // monetization
  isFree: z.boolean(),
  priceFrom: z.number().nonnegative().max(1_000_000).optional(),
  ticketUrl: z.string().url().max(2000).optional(),
  websiteUrl: z.string().url().max(2000).optional(),
  socials: z.array(socialLink).max(6).optional(),

  sponsored: z.boolean().optional(), // honored only if claims allow

  // categorization
  activityType: z.string().trim().min(1).max(60).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
});

/* ------------------------------- handler --------------------------------- */

type Api<T> = { success: true; data: T } | { success: false; message: string; reasons?: string[] };

export async function POST(req: NextRequest) {
  try {
    // Initialize Firestore/Auth and do a connectivity check
    await ensureAdminReady();
    const { adminAuth, adminDb } = getFirebaseAdmin();

    // 1) Auth
    const tokenStr = bearer(req);
    if (!tokenStr) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Missing Authorization bearer token.' },
        { status: 401, headers: cacheOff() }
      );
    }

    const decoded = await adminAuth.verifyIdToken(tokenStr, true).catch(() => null); // revocation-aware
    if (!decoded) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Invalid token.' },
        { status: 401, headers: cacheOff() }
      );
    }

    const claims = extractClaims(decoded);

    // 1.1) Enforce BUSINESS account + verification/capability
    const roles: string[] = Array.isArray(claims.roles) ? claims.roles : [];
    const role = claims.role;
    const isBusiness =
      roles.includes('business') || role === 'business' || role === 'businessVerified';

    const allowedToPost = claims.businessVerified === true || canPostEvents(claims) === true;
    if (!isBusiness || !allowedToPost) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Only verified business accounts can create events.' },
        { status: 403, headers: cacheOff() }
      );
    }

    const uid = claims.uid;
    if (!uid) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Invalid token (missing uid).' },
        { status: 401, headers: cacheOff() }
      );
    }

    // 2) Validate body
    const body = await req.json().catch(() => null);
    const parsed = createEventSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json<Api<never>>(
        {
          success: false,
          message: parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; '),
        },
        { status: 400, headers: cacheOff() }
      );
    }
    const input = parsed.data;

    // 2.1) Paid event sanity: require a price or ticket URL if not free
    if (!input.isFree && !input.priceFrom && !input.ticketUrl) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Paid events must include priceFrom or ticketUrl.' },
        { status: 400, headers: cacheOff() }
      );
    }

    // 2.2) Explicit sponsored permission check → 403 if requested but not allowed
    if (input.sponsored === true && !canCreateSponsored(claims)) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Insufficient permissions to create sponsored events.' },
        { status: 403, headers: cacheOff() }
      );
    }
    const sponsored = input.sponsored === true && canCreateSponsored(claims);

    // 2.3) Derive businessId strictly from token.uid
    const resolvedBusinessId = uid;

    // 2.4) Content moderation
    const [nameMod, descMod] = await Promise.all([
      moderateText(input.name).catch(() => null),
      moderateText(input.description).catch(() => null),
    ]);

    const reasons: string[] = [];
    const pushCategoryReasons = (prefix: 'name' | 'description', mod: any) => {
      if (!mod) return reasons.push(`${prefix}_moderation_failed`);
      const c = mod.categories || {};
      if (c.lowQuality) reasons.push(`${prefix}_low_quality`);
      if (c.hateSpeech) reasons.push(`${prefix}_hateSpeech`);
      if (c.harassment) reasons.push(`${prefix}_harassment`);
      if (c.sexuallyExplicit) reasons.push(`${prefix}_sexuallyExplicit`);
      if (c.dangerousContent) reasons.push(`${prefix}_dangerousContent`);
      if (mod.isSafe === false && reasons.length === 0) reasons.push(`${prefix}_unsafe`);
    };

    pushCategoryReasons('name', nameMod);
    pushCategoryReasons('description', descMod);

    if ((nameMod && nameMod.isSafe === false) || (descMod && descMod.isSafe === false)) {
      try {
        await adminDb.collection('moderationLogs').add({
          type: 'event',
          action: 'denied',
          reasons,
          userId: uid,
          payloadPreview: {
            name: input.name?.slice(0, 140) ?? '',
            description: input.description?.slice(0, 280) ?? '',
          },
          createdAt: FieldValue.serverTimestamp(),
        });
      } catch {
        // best-effort logging
      }
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Event content failed safety checks.', reasons },
        { status: 400, headers: cacheOff() }
      );
    }

    // 3) Load profile for business identity
    const profile = await getUserProfile(uid).catch(() => null);
    if (!profile) {
      return NextResponse.json<Api<never>>(
        { success: false, message: 'Profile not found.' },
        { status: 400, headers: cacheOff() }
      );
    }

    // 4) Build event doc
    const eventsCol = adminDb.collection('events');
    const docRef = eventsCol.doc();

    const eventDoc = {
      id: docRef.id,

      // identity
      organizerId: uid,
      businessId: resolvedBusinessId,
      businessHandle: (profile as any).handle ?? null,
      businessName: (profile as any).name ?? null,
      businessAvatarUrl: (profile as any).avatarUrl ?? (profile as any).photoURL ?? null,

      // content
      name: input.name,
      description: input.description,

      // when & where
      eventDate: input.eventDate,
      eventTime: input.eventTime ?? null,
      location: input.location,
      city: input.city ?? null,
      state: input.state ?? null,
      lat: input.lat ?? null,
      lng: input.lng ?? null,

      // media
      imageUrl: httpsify(input.imageUrl),

      // monetization
      isFree: input.isFree,
      priceFrom: input.priceFrom ?? null,
      ticketUrl: httpsify(input.ticketUrl) ?? null,
      websiteUrl: httpsify(input.websiteUrl) ?? null,
      socials: (input.socials ?? []).map(s => ({ ...s, url: httpsify(s.url) })),

      sponsored,

      // categorization
      activityType: input.activityType ?? null,
      tags: input.tags ?? [],

      // engagement counters
      likesCount: 0,
      commentsCount: 0,

      // timestamps
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    // 5) Write
    await docRef.set(eventDoc);

    return NextResponse.json<Api<{ id: string }>>(
      { success: true, data: { id: docRef.id } },
      { status: 201, headers: cacheOff() }
    );
  } catch (err: any) {
    console.error('[events.create] error', err);
    return NextResponse.json<Api<never>>(
      { success: false, message: 'Internal error creating event.' },
      { status: 500, headers: cacheOff() }
    );
  }
}
