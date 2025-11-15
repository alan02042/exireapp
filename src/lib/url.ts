// src/lib/url.ts

/**
 * Lightweight URL helpers shared by client & server.
 * - Normalizes to https:// where possible
 * - Lowercases host, trims whitespace, strips dangerous javascript: schemes
 * - Provides social-specific validation & normalization
 */

export type SocialType =
  | 'google'
  | 'facebook'
  | 'instagram'
  | 'linkedin'
  | 'tiktok'
  | 'youtube'
  | 'x';

/** Whitelist of social hosts and canonical host we normalize to. */
const SOCIAL_HOSTS: Record<SocialType, string[]> = {
  google:   ['business.google.com', 'g.page', 'maps.google.com', 'goo.gl'],
  facebook: ['facebook.com', 'm.facebook.com', 'fb.com'],
  instagram:['instagram.com', 'www.instagram.com'],
  linkedin: ['linkedin.com', 'www.linkedin.com'],
  tiktok:   ['tiktok.com', 'www.tiktok.com'],
  youtube:  ['youtube.com', 'youtu.be', 'm.youtube.com'],
  x:        ['x.com', 'twitter.com', 'mobile.twitter.com'],
};

/** Canonical host we prefer for each network when rewriting. */
const CANONICAL_HOST: Record<SocialType, string> = {
  google:   'business.google.com',
  facebook: 'facebook.com',
  instagram:'instagram.com',
  linkedin: 'linkedin.com',
  tiktok:   'tiktok.com',
  youtube:  'youtube.com',
  x:        'x.com',
};

type NormalizeUrlOptions = {
  /** Strip query string. Default: true for social, false for generic. */
  stripQuery?: boolean;
  /** Strip hash fragment. Default: true for social, false for generic. */
  stripHash?: boolean;
  /** Force https. Default: true. */
  forceHttps?: boolean;
};

/** Is the string a *plausible* absolute URL after we try to coerce it? */
export function isValidUrl(input?: string | null): boolean {
  return !!coerceUrl(input);
}

/** Returns a normalized https URL string, or null if invalid. */
export function normalizeUrl(input?: string | null, opts?: NormalizeUrlOptions): string | null {
  const url = coerceUrl(input, {
    forceHttps: opts?.forceHttps ?? true,
  });
  if (!url) return null;
  if (opts?.stripQuery ?? false) {
    url.search = '';
  }
  if (opts?.stripHash ?? false) {
    url.hash = '';
  }
  return url.toString();
}

/** Ensure a string uses https scheme; returns null if not a valid URL. */
export function httpsify(input?: string | null): string | null {
  const u = coerceUrl(input, { forceHttps: true });
  return u ? u.toString() : null;
}

/** Extract hostname (lowercased) from any valid URL. */
export function hostnameOf(input?: string | null): string | null {
  const u = coerceUrl(input);
  return u ? u.hostname.toLowerCase() : null;
}

/** Try to infer the social network from the URL host. */
export function inferSocialType(input?: string | null): SocialType | null {
  const host = hostnameOf(input);
  if (!host) return null;
  for (const [type, hosts] of Object.entries(SOCIAL_HOSTS) as [SocialType, string[]][]) {
    if (hosts.some(h => host === h || host.endsWith(`.${h}`))) {
      return type;
    }
  }
  return null;
}

/** Does the URL look like a valid link for this social network? */
export function isValidSocialUrl(type: SocialType, input?: string | null): boolean {
  return !!normalizeSocialUrl(type, input);
}

/**
 * Normalize a social URL to a canonical host, https scheme, and clean path.
 * Returns null if the URL doesn’t belong to the requested network.
 *
 * Examples:
 *  - x/twitter:   https://twitter.com/acme  -> https://x.com/acme
 *  - instagram:   instagram.com/Acme/      -> https://instagram.com/acme
 *  - youtube:     youtu.be/xyz?...         -> https://youtube.com/watch?v=xyz
 *  - facebook:    m.facebook.com/acme?x=y  -> https://facebook.com/acme
 */
export function normalizeSocialUrl(type: SocialType, input?: string | null): string | null {
  const u = coerceUrl(input, { forceHttps: true });
  if (!u) return null;

  const host = u.hostname.toLowerCase();
  const isKnown = SOCIAL_HOSTS[type].some(h => host === h || host.endsWith(`.${h}`));
  if (!isKnown) return null;

  // Rewrite host to canonical
  u.hostname = CANONICAL_HOST[type];

  // Network-specific path rewrites
  switch (type) {
    case 'x': {
      // twitter.com/* => x.com/*
      // Drop query/fragment by default
      u.search = '';
      u.hash = '';
      u.pathname = cleanPath(u.pathname);
      break;
    }
    case 'instagram':
    case 'facebook':
    case 'linkedin':
    case 'tiktok': {
      // Keep path, strip query/hash
      u.search = '';
      u.hash = '';
      u.pathname = cleanPath(u.pathname);
      break;
    }
    case 'youtube': {
      // youtu.be/<id> => youtube.com/watch?v=<id>
      // Keep /@handle and /channel paths as-is
      u.hash = '';
      const p = cleanPath(u.pathname);
      if (host === 'youtu.be') {
        const id = p.replace(/^\//, '');
        if (id) {
          u.pathname = '/watch';
          u.search = `?v=${encodeURIComponent(id)}`;
        }
      } else {
        u.pathname = p || '/';
        // Keep existing watch/channel/@handle but drop tracking params
        if (u.pathname.startsWith('/watch')) {
          const v = new URLSearchParams(u.search).get('v');
          u.search = v ? `?v=${encodeURIComponent(v)}` : '';
        } else {
          u.search = '';
        }
      }
      break;
    }
    case 'google': {
      // business.google.com, g.page, maps.google.com → prefer business.google.com
      // Keep path, strip query/hash
      u.search = '';
      u.hash = '';
      u.pathname = cleanPath(u.pathname);
      break;
    }
  }

  return u.toString();
}

/** Normalize a generic website URL (https, lowercased host, no extra spaces). */
export function normalizeWebsiteUrl(input?: string | null): string | null {
  // Don’t strip query/hash here — websites may use them legitimately.
  return normalizeUrl(input, { forceHttps: true, stripQuery: false, stripHash: false });
}

/* ──────────────────────────────────────────────────────────────
 * Internals
 * ──────────────────────────────────────────────────────────── */

/**
 * Coerce common user inputs into a URL instance:
 *  - prepends https:// if scheme missing
 *  - lowercases host
 *  - rejects javascript:, data:, mailto:, tel:
 */
function coerceUrl(
  input?: string | null,
  opts: { forceHttps?: boolean } = {}
): URL | null {
  if (!input) return null;
  const raw = String(input).trim();
  if (!raw) return null;

  // Fast-fail dangerous schemes
  const lower = raw.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:')
  ) {
    return null;
  }

  let candidate = raw;
  if (!/^[a-z]+:\/\//i.test(candidate)) {
    // No scheme → assume https
    candidate = `https://${candidate}`;
  }

  try {
    const url = new URL(candidate);

    // Optional scheme hardening
    if (opts.forceHttps !== false) {
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
      url.protocol = 'https:';
    } else {
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    }

    // Normalize host to lowercase
    url.hostname = url.hostname.toLowerCase();

    return url;
  } catch {
    return null;
  }
}

/** Tidy path: collapse multiple slashes, trim trailing slash (except root). */
function cleanPath(pathname: string): string {
  let p = pathname || '/';
  p = p.replace(/\/{2,}/g, '/');
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  return p;
}

/* ──────────────────────────────────────────────────────────────
 * Convenience helpers for SocialLink arrays
 * ──────────────────────────────────────────────────────────── */

/** Normalize a list of {type,url} pairs; invalid entries are filtered out. */
export function normalizeSocialLinks(
  links: Array<{ type: SocialType; url: string | null | undefined }> | null | undefined
): Array<{ type: SocialType; url: string }> {
  if (!Array.isArray(links)) return [];
  const out: Array<{ type: SocialType; url: string }> = [];
  for (const l of links) {
    if (!l || !l.type) continue;
    const url = normalizeSocialUrl(l.type, l.url);
    if (url) out.push({ type: l.type, url });
  }
  // Deduplicate by (type,url)
  const uniqKey = (x: { type: SocialType; url: string }) => `${x.type}|${x.url}`;
  const seen = new Set<string>();
  return out.filter((x) => {
    const k = uniqKey(x);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
