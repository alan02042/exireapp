// src/features/groups/pages/VenturesPage.tsx
'use client';

import type { Group } from '@/types/group';
import { GroupList } from '@/features/groups/components/GroupList';
import { Backpack } from 'lucide-react';
import { getWallCategories } from '@/services/wall-service';
import type { WallCategory } from '@/types/wall';
import { useAuth } from '@/lib/auth';
import { useState, useEffect, useMemo } from 'react';
import { getUserProfile } from '@/services/user-service';
import type { UserProfile } from '@/types/user';
import { useSearchParams } from 'next/navigation';
import InlineFilters from '@/features/groups/components/InlineFilters';

type Props = { initialGroups: Group[] };

export default function VenturesPage({ initialGroups }: Props) {
  const [wallCategories, setWallCategories] = useState<WallCategory[]>([]);
  const { currentUser } = useAuth();
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const searchParams = useSearchParams();
  const cityQuery = searchParams.get('city')?.trim() || undefined; // URL drives filtering

  // Canonical id for fetching profile (prefer id, fallback to uid)
  const myId = useMemo(
    () => (currentUser as any)?.id ?? (currentUser as any)?.uid ?? null,
    [currentUser]
  );

  useEffect(() => {
    const fetchData = async () => {
      setIsLoading(true);
      try {
        const wallCategoriesData = await getWallCategories();
        setWallCategories(
          wallCategoriesData.map((cat: any) => ({
            slug: cat.slug,
            name: cat.name,
            description: cat.description,
            imageUrl: cat.imageUrl,
            postCount: cat.postCount || 0,
            icon: cat.icon || 'MountainSnow',
          }))
        );

        if (myId) {
          const profile = await getUserProfile(myId);
          setUserProfile(profile);
        }
      } catch (error) {
        console.error('Failed to fetch data:', error);
      } finally {
        setIsLoading(false);
      }
    };
    fetchData();
  }, [myId]);

  return (
    <div className="container mx-auto px-4 py-4 md:py-8">
      <header className="mb-4 md:mb-8 text-center">
        <h1 className="hidden md:flex text-3xl md:text-4xl font-bold font-headline mb-2 items-center justify-center">
          <Backpack className="w-8 h-8 mr-3 text-primary" />
          Ventures
        </h1>
        <p className="text-lg text-muted-foreground">Don&apos;t go alone. Join others.</p>
      </header>

      <InlineFilters
        className="mt-2"
        mode="ventures"
        wallCategories={wallCategories}
        defaultCity={userProfile?.city ?? undefined}   // UI hint only
        country={userProfile?.country ?? undefined}
      />

      <GroupList
        filterType="one-time"
        cityFilter={cityQuery}                 // URL-driven; no profile fallback
        initialGroups={initialGroups}         // server-authoritative data
        // disableClientFetch                   // uncomment if your GroupList supports this prop
      />
    </div>
  );
}
