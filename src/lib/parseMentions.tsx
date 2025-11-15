// src/lib/parseMentions.tsx
import type { ReactNode } from 'react';

type MentionsOptions = {
  /** Build the href for a given handle. Defaults to `/profile/:handle` */
  hrefForHandle?: (handle: string) => string;
  /** Classes for the link */
  className?: string;
};

/**
 * Parse @mentions into JSX links.
 * - Skips emails: `foo@bar.com` won't match.
 * - Allowed handle chars: letters, numbers, underscore, dot, hyphen.
 * - Length: 2–32 characters.
 */
export function parseMentions(text: string, opts?: MentionsOptions): ReactNode[] {
  const hrefForHandle =
    opts?.hrefForHandle ?? ((h: string) => `/profile/${encodeURIComponent(h)}`);
  const linkClass = opts?.className ?? 'text-primary hover:underline';

  // Match: (start|non-word) @handle (not followed by handle char)
  // Avoids emails because the char before @ in emails is a word char.
  const re = /(^|[^A-Za-z0-9_])@([A-Za-z0-9._-]{2,32})(?![A-Za-z0-9._-])/g;

  const out: ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;

  while ((m = re.exec(text)) !== null) {
    const [full, prefix, handle] = m;
    const start = m.index;

    // Push text before the match
    if (start > last) out.push(text.slice(last, start));

    // Push the prefix character (if any)
    if (prefix) out.push(prefix);

    // Push the linked handle
    out.push(
      <a key={`mention-${start}`} href={hrefForHandle(handle)} className={linkClass}>
        @{handle}
      </a>
    );

    last = start + full.length;
  }

  // Remainder
  if (last < text.length) out.push(text.slice(last));

  return out;
}
