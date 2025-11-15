// src/app/api/public/config/route.ts
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

export async function GET() {
  // Static or Firestore-backed banner config
  const banner = {
    imageUrl: '/banners/exire_banner.webp', // served from /public
    alt: 'Exire seasonal banner',
    height: 160,                            // match SeasonalBanner default
    linkUrl: null,                          // e.g. '/halloween'
    // Optional scheduling window:
    // startsAt: '2025-10-01T00:00:00Z',
    // endsAt:   '2025-11-01T00:00:00Z',
  };

  return NextResponse.json(
    { banner },
    {
      headers: {
        'Cache-Control': 'no-store, must-revalidate',
      },
    }
  );
}
