// src/services/business-application-service.ts
'use client';

import { fetchWithTimeout } from '@/lib/user-actions';
import { app } from '@/lib/firebase';
import { getAuth } from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  onSnapshot,
  Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';

/* ────────────────────────────────────────────────────────────
 * Types aligned to canonical collection: business_applications/{uid}
 * ──────────────────────────────────────────────────────────── */

export type SocialLink = { type: 'google'|'facebook'|'instagram'|'linkedin'|'tiktok'|'youtube'|'x'; url: string };

export type BusinessApplicationStatus =
  | 'pending'
  | 'auto_approved'
  | 'approved'
  | 'rejected'
  | 'needs_info';

export type BusinessApplicationDoc = {
  id: string;                 // == userId
  userId: string;

  // identity / contact
  applicantName: string | null;
  businessName: string;
  website: string | null;
  email: string | null;
  phone: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  socials: SocialLink[];
  additionalNotes: string | null;

  // scoring / risk
  riskLevel?: 'low' | 'medium' | 'high';
  score?: number;
  checks?: Array<{ key: string; passed: boolean; weight: number }>;

  // review lifecycle
  status: BusinessApplicationStatus;
  reviewerId?: string | null;
  reviewNotes?: string | null;
  requestedFields?: string[]; // present when 'needs_info'
  decisionSource?: 'auto' | 'manual' | null;
  approvedAt?: Timestamp | null;

  // housekeeping
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;

  // legacy container the scorer might set
  applicationDecision?: {
    status?: BusinessApplicationStatus | 'pending';
    reason?: string | null;
    decidedAt?: Timestamp | null;
    resubmitAfter?: Timestamp | null;
  };
};

/* Payload expected by /api/business-applications/submit (matches the Wizard) */
export type SubmitPayload = {
  legalName: string;
  websiteUrl?: string | null;
  contactEmail: string;
  contactPhone?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  description?: string | null;     // wizard combines notes + proof link
  socials?: Array<SocialLink>;
  helpIntent: 'promote_now' | 'promote_future';
};

/* ────────────────────────────────────────────────────────────
 * Helpers
 * ──────────────────────────────────────────────────────────── */

async function withAuthHeaders(base: HeadersInit = {}): Promise<HeadersInit> {
  try {
    const token = await getAuth().currentUser?.getIdToken();
    return token ? { ...base, Authorization: `Bearer ${token}` } : base;
  } catch {
    return base;
  }
}

function asTs(v: any): Timestamp | null {
  return v instanceof Timestamp ? v : null;
}

function sanitizeAppDoc(id: string, data: any): BusinessApplicationDoc {
  return {
    id,
    userId: String(data.userId ?? id),
    applicantName: data.applicantName ?? null,
    businessName: String(data.businessName ?? 'Business'),
    website: data.website ?? null,
    email: data.email ?? null,
    phone: data.phone ?? null,
    address: data.address ?? null,
    city: data.city ?? null,
    state: data.state ?? null,
    socials: Array.isArray(data.socials) ? data.socials : [],
    additionalNotes: data.additionalNotes ?? null,

    riskLevel: data.riskLevel ?? undefined,
    score: typeof data.score === 'number' ? data.score : undefined,
    checks: Array.isArray(data.checks) ? data.checks : undefined,

    status: (data.status ?? 'pending') as BusinessApplicationStatus,
    reviewerId: data.reviewerId ?? null,
    reviewNotes: data.reviewNotes ?? null,
    requestedFields: Array.isArray(data.requestedFields) ? data.requestedFields : undefined,
    decisionSource: data.decisionSource ?? null,
    approvedAt: asTs(data.approvedAt),

    createdAt: asTs(data.createdAt),
    updatedAt: asTs(data.updatedAt),

    applicationDecision: data.applicationDecision
      ? {
          status: data.applicationDecision.status,
          reason: data.applicationDecision.reason ?? null,
          decidedAt: asTs(data.applicationDecision.decidedAt),
          resubmitAfter: asTs(data.applicationDecision.resubmitAfter),
        }
      : undefined,
  };
}

/* ────────────────────────────────────────────────────────────
 * API: Submit (POST /api/business-applications/submit)
 * ──────────────────────────────────────────────────────────── */

export async function submitBusinessApplication(
  payload: SubmitPayload
): Promise<{ success: true; id: string; status: BusinessApplicationStatus } | { success: false; message: string }> {
  const headers = await withAuthHeaders({ 'Content-Type': 'application/json' });

  const res = await fetchWithTimeout('/api/business-applications/submit', {
    method: 'POST',
    headers,
    cache: 'no-store',
    credentials: 'same-origin',
    body: JSON.stringify(payload),
    timeoutMs: 20000,
  });

  let body: any = undefined;
  try {
    body = await res.json();
  } catch {
    // ignore parse errors
  }

  if (!res.ok || body?.success !== true) {
    return { success: false, message: body?.message || `Submit failed (${res.status})` };
  }

  // API returns { success: true, data: { id, status } }
  const id: string = body?.data?.id ?? body?.applicationId ?? '';
  const status: BusinessApplicationStatus = body?.data?.status ?? body?.status ?? 'pending';
  return { success: true, id, status };
}

/* ────────────────────────────────────────────────────────────
 * Firestore: Realtime listener for my single canonical doc
 * ──────────────────────────────────────────────────────────── */

export function listenMyBusinessApplication(
  uid: string,
  opts: {
    onData: (app: BusinessApplicationDoc | null) => void;
    onError?: (err: unknown) => void;
  }
): Unsubscribe {
  if (!uid) return () => {};

  const db = getFirestore(app);
  const ref = doc(db, 'business_applications', uid);

  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        opts.onData(null);
        return;
      }
      opts.onData(sanitizeAppDoc(snap.id, snap.data()));
    },
    (err) => opts.onError?.(err)
  );
}

/* ────────────────────────────────────────────────────────────
 * Firestore: One-shot fetch of my application
 * ──────────────────────────────────────────────────────────── */

export async function getMyBusinessApplication(uid: string): Promise<BusinessApplicationDoc | null> {
  if (!uid) return null;
  const db = getFirestore(app);
  const ref = doc(db, 'business_applications', uid);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  return sanitizeAppDoc(snap.id, snap.data());
}
