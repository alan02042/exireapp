//src/services/wall-service.ts:
'use server';

import { adminDb } from '@/lib/firebase-admin';
import { WALL_CATEGORIES_COLLECTION } from '@/lib/constants';
import { WallCategory } from '@/types/wall';

/**
 * Fetch a single wall category by its slug (document ID)
 */
export async function getWallCategoryBySlug(slug: string): Promise<WallCategory | null> {
  const doc = await adminDb.collection(WALL_CATEGORIES_COLLECTION).doc(slug).get();
  if (!doc.exists) return null;
  return doc.data() as WallCategory;
}

export async function getWallCategories(options?: { city?: string | null }): Promise<WallCategory[]> {
  const { city } = options || {};

  const snapshot = await adminDb.collection('wallCategories').get();

  const categories = snapshot.docs.map(doc => ({
    slug: doc.id,
    ...(doc.data() as Omit<WallCategory, 'slug'>),
  }));

  return categories;
}
