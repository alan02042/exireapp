// src/lib/server-guards.ts
import { NextResponse } from 'next/server';
import type { Claims } from './auth-claims';
import { canPostEvents, canCreateSponsored } from './auth-claims';

type Api<T> = { success: true; data: T } | { success: false; message: string };

// Reusable cache-busting headers for API responses
export const NO_STORE_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store',
  Pragma: 'no-cache',
  Expires: '0',
};

export function assertCanPostEvents<T = never>(
  claims: Partial<Claims> | null | undefined,
  noStore: Record<string, string> = NO_STORE_HEADERS
) {
  if (!canPostEvents(claims)) {
    return NextResponse.json<Api<T>>(
      { success: false, message: 'Insufficient permissions to create events.' },
      { status: 403, headers: noStore }
    );
  }
  return null; // ok
}

export function assertCanCreateSponsoredPosts<T = never>(
  claims: Partial<Claims> | null | undefined,
  noStore: Record<string, string> = NO_STORE_HEADERS
) {
  if (!canCreateSponsored(claims)) {
    return NextResponse.json<Api<T>>(
      { success: false, message: 'Insufficient permissions to create sponsored posts.' },
      { status: 403, headers: noStore }
    );
  }
  return null; // ok
}
