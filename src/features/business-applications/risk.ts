// src/features/business-applications/risk.ts
import type { CreateBusinessApplicationInput, ApplicationCheck } from './schema';

const DISPOSABLE_DOMAINS = new Set<string>([
  'mailinator.com',
  'tempmail.com',
  '10minutemail.com',
  'guerrillamail.com',
]);

const FREE_EMAIL_DOMAINS = new Set<string>([
  'gmail.com',
  'yahoo.com',
  'outlook.com',
  'hotmail.com',
  'icloud.com',
  'proton.me',
  'aol.com',
  'live.com',
]);

/** ─────────────────────────────────────────────────────────────
 * Normalizers — support both legacy and new payload shapes
 *  - legacy: website, email, phone, additionalNotes
 *  - new   : websiteUrl, contactEmail, contactPhone, description
 * ─────────────────────────────────────────────────────────────*/
function normWebsite(input: CreateBusinessApplicationInput): string | undefined {
  const raw = (input as any).website ?? (input as any).websiteUrl;
  try {
    if (!raw) return undefined;
    const s = String(raw).trim();
    if (!s) return undefined;
    // Throws if invalid
    new URL(s.startsWith('http') ? s : `https://${s}`);
    return s.startsWith('http') ? s : `https://${s}`;
  } catch {
    return undefined;
  }
}

function normEmail(input: CreateBusinessApplicationInput): string | undefined {
  const e = (input as any).email ?? (input as any).contactEmail;
  if (!e) return undefined;
  const s = String(e).trim();
  return s.includes('@') ? s : undefined;
}

function normPhone(input: CreateBusinessApplicationInput): string | undefined {
  const p = (input as any).phone ?? (input as any).contactPhone;
  const s = typeof p === 'string' ? p.trim() : '';
  return s ? s : undefined;
}

function normAddress(input: CreateBusinessApplicationInput): string | undefined {
  const a = (input as any).address;
  const s = typeof a === 'string' ? a.trim() : '';
  return s || undefined;
}

function normNotes(input: CreateBusinessApplicationInput): string {
  const s = (input as any).additionalNotes ?? (input as any).description ?? '';
  return String(s);
}

function normSocials(input: CreateBusinessApplicationInput): Array<{ type: string; url: string }> {
  const arr = Array.isArray((input as any).socials) ? (input as any).socials : [];
  return arr
    .map((s: any) => {
      const type = String(s?.type || '').trim();
      const url = String(s?.url || '').trim();
      try {
        if (!type || !url) return null;
        new URL(url);
        return { type, url };
      } catch {
        return null;
      }
    })
    .filter(Boolean) as Array<{ type: string; url: string }>;
}

function domainOfEmail(email?: string): string | undefined {
  if (!email) return undefined;
  const m = email.toLowerCase().match(/@([^@]+)$/);
  return m ? m[1] : undefined;
}

/** ─────────────────────────────────────────────────────────────
 * Check & score (keep weights aligned with Wizard UI)
 * ─────────────────────────────────────────────────────────────*/
export function computeChecks(input: CreateBusinessApplicationInput): ApplicationCheck[] {
  const email = normEmail(input);
  const emailDomain = domainOfEmail(email);
  const hasCustomEmail = !!emailDomain && !FREE_EMAIL_DOMAINS.has(emailDomain);

  const website = normWebsite(input);
  const websiteOk = !!website;

  const socials = normSocials(input);
  const socialsOk = socials.length > 0;

  const addressOk = !!normAddress(input) && normAddress(input)!.length > 5;
  const phoneStr = normPhone(input) || '';
  const phoneOk = phoneStr.replace(/\D/g, '').length >= 7;

  const notesLen = normNotes(input).trim().length;
  const notesOk = notesLen >= 100;

  // proofUrl is no longer a first-class field in the new payload; we skip it.

  const checks: ApplicationCheck[] = [
    { key: 'email_custom_domain', passed: hasCustomEmail, weight: 20 },
    { key: 'website_present', passed: websiteOk, weight: 15 },
    { key: 'social_presence', passed: socialsOk, weight: 10 },
    { key: 'address_provided', passed: addressOk, weight: 10 },
    { key: 'phone_provided', passed: phoneOk, weight: 5 },
    { key: 'notes_quality', passed: notesOk, weight: 10 },
  ];

  return checks;
}

export function computeScore(checks: ApplicationCheck[]): number {
  const total = checks.reduce((s, c) => s + c.weight, 0) || 1;
  const earned = checks.reduce((s, c) => s + (c.passed ? c.weight : 0), 0);
  return Math.round((earned / total) * 100);
}

/**
 * Returns a normalized risk level, score and checks array.
 * Preflight heuristic only; your Firestore trigger does authoritative scoring.
 */
export function evaluateApplication(input: CreateBusinessApplicationInput): {
  riskLevel: 'low' | 'medium' | 'high';
  score: number;
  checks: ApplicationCheck[];
} {
  const email = normEmail(input);
  const emailDomain = domainOfEmail(email);
  const disposableEmail = !!emailDomain && DISPOSABLE_DOMAINS.has(emailDomain);

  const checks = computeChecks(input);
  const score = computeScore(checks);

  // Hard fail for disposable domains
  if (disposableEmail) {
    return { riskLevel: 'high', score, checks };
  }

  // Soft thresholds (tune if needed)
  const hasWebsite = !!normWebsite(input);
  const hasSocial = normSocials(input).length > 0;

  if (score >= 70) return { riskLevel: 'low', score, checks };
  if (score >= 40) return { riskLevel: 'medium', score, checks };
  if (!hasWebsite && !hasSocial) return { riskLevel: 'high', score, checks };
  return { riskLevel: 'medium', score, checks };
}

/** Back-compat shim for older call sites */
export function classifyRisk(input: CreateBusinessApplicationInput): 'low' | 'medium' | 'high' {
  return evaluateApplication(input).riskLevel;
}
