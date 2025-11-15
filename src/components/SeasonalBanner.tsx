// src/components/SeasonalBanner.tsx
'use client';

import * as React from 'react';

type Banner = {
  imageUrl: string;
  alt?: string;
  height?: number;        // px; defaults to 160
  linkUrl?: string | null;
  startsAt?: string;      // ISO (optional)
  endsAt?: string;        // ISO (optional)
};

export function SeasonalBanner() {
  const [banner, setBanner] = React.useState<Banner | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/public/config', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        const b: Banner | undefined = data?.banner;
        if (!b?.imageUrl) return;

        // Client-side time window check (double safety)
        const now = Date.now();
        const okStart = !b.startsAt || now >= Date.parse(b.startsAt);
        const okEnd = !b.endsAt || now <= Date.parse(b.endsAt);

        if (!cancelled && okStart && okEnd) setBanner(b);
      } catch {}
    })();
    return () => { cancelled = true; };
  }, []);

  // Fallback (no API / no banner)
  if (!banner?.imageUrl) {
    return (
      <div className="w-full">
        <div
          role="img"
          aria-label="Exire banner"
          style={{
            height: 160, // taller default
            backgroundImage: 'url(/banners/exire_banner.webp)',
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            borderRadius: 0, // let the Card control rounding
          }}
        />
      </div>
    );
  }

  const style: React.CSSProperties = {
    height: banner.height ?? 160, // default to 160 here too
    backgroundImage: `url(${banner.imageUrl})`,
    backgroundSize: 'cover',
    backgroundPosition: 'center',
    borderRadius: 0, // let the Card control rounding
  };

  const content = <div role="img" aria-label={banner.alt ?? 'Exire banner'} style={style} />;

  return (
    <div className="w-full">
      {banner.linkUrl ? (
        <a
          href={banner.linkUrl}
          aria-label="Banner link"
          // target/rel only matter if you link externally
          // target="_blank" rel="noopener noreferrer"
        >
          {content}
        </a>
      ) : content}
    </div>
  );
}
