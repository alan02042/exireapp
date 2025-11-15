// app/walls/[category]/page.tsx
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { CategoryWall } from '@/components/walls/CategoryWall';
import { getWallCategoryBySlug } from '@/services/wall-service';

export const dynamic = 'force-dynamic';

interface CategoryWallPageProps {
  params: { category: string };
}

// Keep this in sync with the layout's normalization
function normalizeSlug(raw: string): string {
  const decoded = (() => {
    try { return decodeURIComponent(raw || ''); } catch { return raw || ''; }
  })();
  return decoded
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')      // spaces/underscores -> hyphen
    .replace(/[^a-z0-9-]/g, '')   // drop punctuation
    .replace(/--+/g, '-')         // collapse dup hyphens
    .replace(/^-+|-+$/g, '');     // trim hyphens
}

export default async function CategoryWallPage({ params }: CategoryWallPageProps) {
  const slug = normalizeSlug(params.category);
  const wall = await getWallCategoryBySlug(slug);

  if (!wall) notFound();

  // Use canonical slug from DB to avoid drift
  return <CategoryWall categoryName={wall.name} slug={wall.slug} />;
}

// Optional SEO
export async function generateMetadata({ params }: CategoryWallPageProps): Promise<Metadata> {
  const slug = normalizeSlug(params.category);
  const wall = await getWallCategoryBySlug(slug);

  if (!wall) {
    return { title: 'Category not found • Exire' };
  }

  const title = `${wall.name} • Exire`;
  return {
    title,
    description: `Explore posts in ${wall.name} on Exire.`,
    openGraph: { title },
    twitter: { title },
  };
}
