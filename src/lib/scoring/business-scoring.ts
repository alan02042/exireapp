// src/lib/scoring/business-scoring.ts
import type { SocialLink } from '@/types/business-application';

const FREE = new Set([
  'gmail.com',
  'yahoo.com',
  'outlook.com',
  'hotmail.com',
  'icloud.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'zoho.com',
  'mail.com',
  'yandex.com',
  'live.com',
]);

export type Decision =
  | { status: 'approved'; reason: string }
  | { status: 'manual'; reason: string }
  | { status: 'denied'; reason: string };

export type Breakdown = Record<string, number>;

export type ComputeInput = {
  userId?: string;
  email?: string | null;
  emailVerified?: boolean; // pass true if you know it (optional)
  phone?: string | null;
  website?: string | null;
  socials?: SocialLink[];
};

export type ComputeResult = {
  score: number;
  breakdown: Breakdown;
  decision: Decision;
};

export function extractDomain(email?: string | null): string | null {
  if (!email) return null;
  const e = email.trim();
  const i = e.lastIndexOf('@');
  return i > 0 ? e.slice(i + 1).toLowerCase() : null;
}

function validUrl(u?: string | null): string | null {
  if (!u) return null;
  try {
    const s = u.startsWith('http') ? u : `https://${u}`;
    const url = new URL(s);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

export const WEIGHTS = {
  businessEmailAdded: 10,
  businessEmailVerified: 20,
  nonFreeDomain: 15,

  personalEmailAdded: 5,
  freeDomain: 10,
  personalEmailVerified: 20,

  phoneAdded: 10,
  anySocialLink: 5,
  perPlatform: 5, // up to +35
  websiteAdded: 10,
} as const;

export function computeBusinessScore(input: ComputeInput): ComputeResult {
  const breakdown: Breakdown = {};
  let score = 0;

  const email = (input.email ?? '').trim();
  const domain = extractDomain(email);
  const isFree = !!domain && FREE.has(domain);
  const emailVerified = !!input.emailVerified;

  // phone
  const phoneOk = !!(input.phone && input.phone.replace(/\D/g, '').length >= 7);
  if (phoneOk) {
    breakdown.phone_added = WEIGHTS.phoneAdded;
    score += WEIGHTS.phoneAdded;
  }

  // website
  const websiteOk = !!validUrl(input.website);
  if (websiteOk) {
    breakdown.website_added = WEIGHTS.websiteAdded;
    score += WEIGHTS.websiteAdded;
  }

  // socials
  const socials = Array.isArray(input.socials) ? input.socials : [];
  const validSocials = socials.filter((s) => !!validUrl(s?.url));
  if (validSocials.length > 0) {
    breakdown.any_social_link = WEIGHTS.anySocialLink;
    score += WEIGHTS.anySocialLink;
  }
  // Count unique platforms and cap at 7
  const uniquePlatforms = new Set(validSocials.map((s) => s.type));
  const perPlatformPts = Math.min(uniquePlatforms.size, 7) * WEIGHTS.perPlatform;
  if (perPlatformPts) {
    breakdown.social_platforms = perPlatformPts;
    score += perPlatformPts;
  }

  // email tracks
  if (email) {
    if (isFree) {
      breakdown.personal_email_added = WEIGHTS.personalEmailAdded;
      score += WEIGHTS.personalEmailAdded;

      breakdown.free_domain = WEIGHTS.freeDomain;
      score += WEIGHTS.freeDomain;

      if (emailVerified) {
        breakdown.personal_email_verified = WEIGHTS.personalEmailVerified;
        score += WEIGHTS.personalEmailVerified;
      }
    } else {
      breakdown.business_email_added = WEIGHTS.businessEmailAdded;
      score += WEIGHTS.businessEmailAdded;

      breakdown.non_free_domain = WEIGHTS.nonFreeDomain;
      score += WEIGHTS.nonFreeDomain;

      if (emailVerified) {
        breakdown.business_email_verified = WEIGHTS.businessEmailVerified;
        score += WEIGHTS.businessEmailVerified;
      }
    }
  }

  // Clamp (weights can sum slightly over 100)
  score = Math.max(0, Math.min(105, score));

  let decision: Decision;
  if (score >= 66) {
    decision = { status: 'approved', reason: 'Score ≥ 66 — auto-approved' };
  } else if (score >= 56) {
    decision = { status: 'manual', reason: 'Score 56–65 — manual review' };
  } else {
    decision = { status: 'denied', reason: 'Score < 56 — insufficient proof' };
  }

  return { score, breakdown, decision };
}

/** Idempotency signature for loop guard */
export function scoringSignature(input: ComputeInput): string {
  const socials = (input.socials ?? [])
    .map((s) => `${s.type}:${(s.url || '').trim()}`)
    .sort();
  return JSON.stringify({
    email: (input.email || '').toLowerCase(),
    phone: !!(input.phone && input.phone.replace(/\D/g, '').length >= 7),
    website: !!validUrl(input.website),
    socials,
    emailVerified: !!input.emailVerified,
  });
}
