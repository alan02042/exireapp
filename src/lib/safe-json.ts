// src/lib/safe-json.ts
import { NextResponse } from 'next/server';
import { toSerializable } from '@/lib/serialize';

type InitOrStatus = number | ResponseInit | undefined;

function normalizeInit(init?: InitOrStatus): ResponseInit | undefined {
  if (typeof init === 'number') return { status: init };
  return init;
}

/** Safely JSON-ify any Firestore/Admin objects before responding. */
export function safeJson(data: unknown, init?: InitOrStatus) {
  return NextResponse.json(toSerializable(data), normalizeInit(init));
}
