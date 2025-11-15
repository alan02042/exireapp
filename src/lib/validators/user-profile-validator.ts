// src/lib/validators/user-profile-validator.ts

const MAX_BIO_LENGTH = 300;
const MAX_PLACE_LEN = 100;

const SOCIAL_KEYS = ['instagram', 'facebook', 'x', 'linkedin', 'youtube', 'tiktok'] as const;
type SocialKey = (typeof SOCIAL_KEYS)[number];

// Back-compat alias: allow "twitter" but treat as "x"
const SOCIAL_ALIASES: Record<string, SocialKey> = { twitter: 'x' };

// Accept either flat keys or dot-paths like "socialLinks.instagram"
const SOCIAL_PATHS: readonly string[] = [
  ...SOCIAL_KEYS,
  ...SOCIAL_KEYS.map((k) => `socialLinks.${k}`),
  'twitter',
  'socialLinks.twitter',
];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

function getValue(updates: Partial<Record<string, any>>, key: string): unknown {
  if (key.includes('.')) {
    // dot-path lookup
    const parts = key.split('.');
    let cur: any = updates;
    for (const p of parts) {
      if (cur == null || typeof cur !== 'object') return undefined;
      cur = cur[p];
    }
    return cur;
  }
  return (updates as any)[key];
}

function* iterSocialEntries(updates: Partial<Record<string, any>>): Generator<[SocialKey, string]> {
  for (const key of SOCIAL_PATHS) {
    const raw = getValue(updates, key);
    if (!isNonEmptyString(raw)) continue;

    // Normalize alias (twitter → x)
    const leaf = key.split('.').pop()!;
    const canonical = (SOCIAL_ALIASES[leaf] ?? (leaf as SocialKey)) as SocialKey;

    // Only yield canonical keys we actually support
    if ((SOCIAL_KEYS as readonly string[]).includes(canonical)) {
      yield [canonical, raw.trim()];
    }
  }
}

function assertValidUrlHttpHttps(url: string, fieldLabel: string, errors: string[]) {
  try {
    const normalized = url.startsWith('http') ? url : `https://${url}`;
    const u = new URL(normalized);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      errors.push(`${fieldLabel} must be a valid URL starting with http or https.`);
    }
  } catch {
    errors.push(`${fieldLabel} must be a valid URL.`);
  }
}

function assertReasonableDate(dateStr: string, fieldLabel: string, errors: string[]) {
  if (!DATE_RE.test(dateStr)) {
    errors.push(`${fieldLabel} must be in YYYY-MM-DD format.`);
    return;
  }
  const [y, m, d] = dateStr.split('-').map((n) => parseInt(n, 10));
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    errors.push(`${fieldLabel} is not a valid calendar date.`);
    return;
  }
  const min = new Date(Date.UTC(1900, 0, 1));
  const today = new Date();
  const todayUTC = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()));
  if (dt < min) errors.push(`${fieldLabel} cannot be before 1900-01-01.`);
  if (dt > todayUTC) errors.push(`${fieldLabel} cannot be in the future.`);
}

function assertAtLeastAge(dateStr: string, minYears: number, fieldLabel: string, errors: string[]) {
  if (!DATE_RE.test(dateStr)) return; // format handled elsewhere
  const [y, m, d] = dateStr.split('-').map((n) => parseInt(n, 10));
  const dob = new Date(Date.UTC(y, m - 1, d));

  const today = new Date();
  const cutoff = new Date(Date.UTC(today.getFullYear() - minYears, today.getMonth(), today.getDate()));

  if (dob > cutoff) {
    errors.push(`${fieldLabel} indicates you are under ${minYears}.`);
  }
}

export type ValidateUserProfileOptions = {
  /** If true, require fields needed for first-time completion (DOB, city, state, country). */
  initialRequired?: boolean;
};

export function validateUserProfileUpdates(
  updates: Partial<Record<string, any>>,
  opts: ValidateUserProfileOptions = {}
): void {
  const errors: string[] = [];
  const { initialRequired = false } = opts;

  // 🚫 Disallow handle changes here (route also guards this)
  if (Object.prototype.hasOwnProperty.call(updates, 'handle')) {
    errors.push('Handle cannot be changed here. Use the handle endpoint.');
  }

  // ✅ Bio length
  const bioRaw = getValue(updates, 'bio');
  if (isNonEmptyString(bioRaw)) {
    const bio = bioRaw.trim();
    if (bio.length > MAX_BIO_LENGTH) {
      errors.push(`Bio exceeds maximum length of ${MAX_BIO_LENGTH} characters.`);
    }
  }

  // ✅ dateOfBirth (YYYY-MM-DD, sane bounds, and ≥ 18 years)
  const dob = getValue(updates, 'dateOfBirth');
  if (isNonEmptyString(dob)) {
    assertReasonableDate(dob, 'dateOfBirth', errors);
    assertAtLeastAge(dob, 18, 'dateOfBirth', errors);
  } else if (initialRequired) {
    errors.push('dateOfBirth is required.');
  }

  // ✅ Location fields (length + required on initial completion)
  for (const k of ['city', 'state', 'country', 'location'] as const) {
    const v = getValue(updates, k);
    if (isNonEmptyString(v)) {
      const trimmed = v.trim();
      if (trimmed.length > MAX_PLACE_LEN) {
        errors.push(`${k} exceeds maximum length of ${MAX_PLACE_LEN} characters.`);
      }
    } else if (initialRequired && (k === 'city' || k === 'state' || k === 'country')) {
      errors.push(`${k} is required.`);
    }
  }

  // ✅ Social links (flat or dot-path, supports twitter→x)
  for (const [key, url] of iterSocialEntries(updates)) {
    assertValidUrlHttpHttps(url, key, errors);
  }

  // 🚨 If any errors, throw
  if (errors.length > 0) {
    // Keep the log brief; large payloads can be noisy
    console.error('[Profile Update Validation Error]', { errors });
    throw new Error(errors.join(' '));
  }
}
