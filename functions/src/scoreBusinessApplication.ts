// functions/src/scoreBusinessApplication.ts
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import * as logger from 'firebase-functions/logger';
import * as admin from 'firebase-admin';

// Adjust the import path if your monorepo layout differs

import {
  computeBusinessScore,
  scoringSignature,
} from "./lib/scoring/business-scoring";

if (!admin.apps.length) admin.initializeApp();
const db = admin.firestore();

/** ------------------------------------------------------------------------
 * Minimal types (aligned with your app types)
 * -------------------------------------------------------------------------*/
type SocialType = 'google'|'facebook'|'instagram'|'linkedin'|'tiktok'|'youtube'|'x';
type SocialLink = { type: SocialType; url: string };
type BusinessApplicationStatus = 'pending' | 'auto_approved' | 'approved' | 'denied';

type AppDoc = {
  id?: string;
  userId?: string;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  socials?: SocialLink[] | null;

  // legacy convenience
  status?: BusinessApplicationStatus;

  // outputs
  score?: number;
  checks?: { key: string; passed: boolean; weight: number }[];

  // decision container
  applicationDecision?: {
    status?: BusinessApplicationStatus | 'pending';
    reason?: string | null;
    decidedAt?: FirebaseFirestore.FieldValue | FirebaseFirestore.Timestamp | Date | null;
    resubmitAfter?: FirebaseFirestore.FieldValue | FirebaseFirestore.Timestamp | Date | null;
  };

  // loop guard
  scoringSignature?: string;
  lastScoredAt?: FirebaseFirestore.FieldValue | FirebaseFirestore.Timestamp | Date | null;

  // bookkeeping
  updatedAt?: FirebaseFirestore.FieldValue | FirebaseFirestore.Timestamp | Date | null;
};

/** ------------------------------------------------------------------------
 * Helpers
 * -------------------------------------------------------------------------*/
function safeStr(x: unknown): string {
  return typeof x === 'string' ? x.trim() : '';
}

/** Only re-score if meaningful inputs changed or outputs are missing. */
function changed(before: any, after: any): boolean {
  // run on create
  if (!before && after) return true;

  // Fields that influence scoring
  const keys: (keyof AppDoc)[] = ['email', 'phone', 'website'];
  for (const k of keys) {
    if (safeStr(before?.[k] as any) !== safeStr(after?.[k] as any)) return true;
  }

  // shallow compare socials
  const sb = (before?.socials ?? []) as SocialLink[];
  const sa = (after?.socials ?? []) as SocialLink[];
  const pack = (arr: SocialLink[]) => arr.map(s => `${s?.type}:${safeStr(s?.url)}`).sort().join('|');
  if (pack(sb) !== pack(sa)) return true;

  // first time population (no score/checks yet)
  if (typeof after?.score !== 'number' || !Array.isArray(after?.checks)) return true;

  return false;
}

async function isAuthEmailVerifiedForUser(userId?: string, email?: string | null): Promise<boolean> {
  if (!userId) return false;
  try {
    const user = await admin.auth().getUser(userId);
    if (email && user.email && user.email.toLowerCase() === email.toLowerCase()) {
      return !!user.emailVerified;
    }
    return !!user.emailVerified;
  } catch {
    return false;
  }
}

/** ------------------------------------------------------------------------
 * Trigger
 * -------------------------------------------------------------------------*/
export const scoreBusinessApplication = onDocumentWritten(
  'businessApplications/{appId}',
  async (event) => {
    const before = event.data?.before?.data() as AppDoc | undefined;
    const after = event.data?.after?.data() as AppDoc | undefined;
    const ref = event.data?.after?.ref;

    if (!after || !ref) return;

    // Skip if nothing relevant changed
    if (!changed(before, after)) {
      logger.debug('No relevant change; skip scoring', { appId: event.params.appId });
      return;
    }

    // Build input for util
    const emailVerified = await isAuthEmailVerifiedForUser(after.userId, after.email);
    const input = {
      userId: after.userId,
      email: after.email ?? null,
      emailVerified,
      phone: after.phone ?? null,
      website: after.website ?? null,
      socials: Array.isArray(after.socials) ? after.socials : [],
    };

    // Loop guard via signature
    const nextSig = scoringSignature(input);
    if (after.scoringSignature && after.scoringSignature === nextSig) {
      logger.debug('Signature unchanged; skip scoring', { appId: event.params.appId });
      return;
    }

    // Compute score + decision via pure util
    const { score, breakdown, decision } = computeBusinessScore(input);

    // Map util decision to stored shape
    const now = admin.firestore.FieldValue.serverTimestamp();
    const mappedStatus: BusinessApplicationStatus =
      decision.status === 'approved' ? 'auto_approved' :
      decision.status === 'manual'   ? 'pending'       :
      'denied';

    const updates: Partial<AppDoc> = {
      score,
      checks: Object.entries(breakdown).map(([key, weight]) => ({
        key,
        passed: (weight as number) > 0,
        weight: weight as number,
      })),
      // convenience top-level (optional)
      status: mappedStatus,
      // canonical decision container
      applicationDecision: {
        status: mappedStatus,
        reason: decision.reason,
        decidedAt: (mappedStatus === 'auto_approved' || mappedStatus === 'denied') ? now : null,
        resubmitAfter:
          mappedStatus === 'denied'
            ? admin.firestore.Timestamp.fromMillis(Date.now() + 48 * 60 * 60 * 1000)
            : null,
      },
      scoringSignature: nextSig,
      lastScoredAt: now,
      updatedAt: now,
    };

    // Manual review queue mirror (only for 56–65 → manual)
    const needsManual = decision.status === 'manual';
    const queueRef = db.doc(`reviewQueues/businessApplications/${event.params.appId}`);

    try {
      if (needsManual) {
        await queueRef.set(
          {
            appId: event.params.appId,
            userId: after.userId ?? null,
            score,
            createdAt: now,
            updatedAt: now,
          },
          { merge: true }
        );
      } else {
        const snap = await queueRef.get();
        if (snap.exists) await queueRef.delete();
      }
    } catch (e) {
      logger.warn('Failed to sync review queue (non-fatal)', {
        appId: event.params.appId,
        error: (e as any)?.message || String(e),
      });
    }

    // Final write
    await ref.set(updates, { merge: true });
    logger.info('Scored business application', {
      appId: event.params.appId,
      score,
      status: updates.status,
    });
  }
);
