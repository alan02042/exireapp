// src/app/walls/[category]/layout.tsx
import type { ReactNode } from 'react';
import type { Metadata } from 'next';
import PostComposerBar from '@/components/feed/PostComposerBar';
import { ScrollMemory } from '@/components/nav/useScrollMemory';
import { formatCategoryName } from '@/lib/format';

export const dynamic = 'force-dynamic';

type Props = { children: ReactNode; params: { category: string } };

function normalizeSlug(raw: string): string {
  const decoded = (() => {
    try {
      return decodeURIComponent(raw || '');
    } catch {
      return raw || '';
    }
  })();
  return decoded
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/--+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const slug = normalizeSlug(params.category);
  const title = `${formatCategoryName(slug)} • Walls`;
  return { title, openGraph: { title }, twitter: { title } };
}

export default function CategoryLayout({ children, params }: Props) {
  const wallSlug = normalizeSlug(params.category);
  const showComposer = wallSlug.length > 0;

  return (
    <>
      <ScrollMemory />

      {/* Composer for slug pages only (mobile by default) */}
      {showComposer && (
        <div className="bg-background sm:hidden">
          <div className="mx-auto w-full max-w-3xl px-4 pb-3 sm:px-4">
            <PostComposerBar associatedWallSlug={wallSlug} />
          </div>
        </div>
      )}

      <div className="mx-auto w-full max-w-3xl px-4 pb-24 sm:px-6">
        {children}
      </div>
    </>
  );
}
