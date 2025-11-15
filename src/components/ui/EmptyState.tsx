'use client';

import { Button } from './button';
import Image from 'next/image';
import Link from 'next/link';

interface EmptyStateProps {
  title: string;
  illustration?: string;
  cta?: {
    label: string;
    href: string;
  };
}

export function EmptyState({ title, illustration, cta }: EmptyStateProps) {
  return (
    <div className="text-center py-10 px-4 sm:px-6 lg:px-8">
      {illustration && (
        <div className="mx-auto mb-6 flex justify-center">
          <Image
            src={illustration}
            alt=""
            width={400}
            height={300}
            priority // ✅ Boost LCP performance
            sizes="(max-width: 768px) 100vw, (max-width: 1024px) 50vw, 400px" // ✅ Prevents layout shift
            className="h-auto w-auto object-contain"
          />
        </div>
      )}
      <h2 className="text-muted-foreground mb-4">{title}</h2>
      {cta && (
        <Button asChild>
          <Link href={cta.href}>{cta.label}</Link>
        </Button>
      )}
    </div>
  );
}
