// src/app/api/recaptcha/verify/route.ts
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

export async function POST(req: Request) {
  try {
    const { token } = await req.json().catch(() => ({}));
    if (!token) {
      return NextResponse.json(
        { success: false, error: 'missing-token' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const secret = process.env.RECAPTCHA_SECRET_KEY;
    if (!secret) {
      return NextResponse.json(
        { success: false, error: 'server-misconfig' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const params = new URLSearchParams({ secret, response: token });
    const resp = await fetch('https://www.google.com/recaptcha/api/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
      cache: 'no-store',
    });

    const data = await resp.json(); // { success, 'error-codes'?, hostname?, challenge_ts? }

    if (!data?.success) {
      return NextResponse.json(
        {
          success: false,
          error: 'invalid-captcha',
          errorCodes: data?.['error-codes'] ?? [],
          hostname: data?.hostname ?? null,
          challenge_ts: data?.challenge_ts ?? null,
        },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return NextResponse.json(
      {
        success: true,
        hostname: data.hostname ?? null,
        challenge_ts: data.challenge_ts ?? null,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (e: any) {
    return NextResponse.json(
      { success: false, error: `server-error: ${e?.message ?? 'unknown'}` },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
