// src/features/groups/pages/SquadsPage.tsx
'use client';

import type { Group } from '@/types/group';
import { GroupList } from '@/features/groups/components/GroupList';
import { UsersRound } from 'lucide-react';
import { getWallCategories } from '@/services/wall-service';
import type { WallCategory } from '@/types/wall';
import { useAuth } from '@/lib/auth';
import { useState, useEffect, useMemo } from 'react';
import { getUserProfile } from '@/services/user-service';
import type { UserProfile } from '@/types/user';
import { useSearchParams } from 'next/navigation';
import InlineFilters from '@/features/groups/components/InlineFilters';

type Props = { initialGroups: Group[] };

export default function SquadsPage({ initialGroups }: Props) {
  const [wallCategories, setWallCategories] = useState<WallCategory[]>([]);
  const { currentUser } = useAuth();
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const searchParams = useSearchParams();
  const cityQuery = searchParams.get('city')?.trim() || undefined;

  // Canonical id for fetching profile (prefer id, fallback to uid)
  const myId = useMemo(
    () => (currentUser as any)?.id ?? (currentUser as any)?.uid ?? null,
    [currentUser]
  );

  useEffect(() => {
    const fetchData = async () => {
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
      }
    };

    fetchData();
  }, [myId]);

  const cityFilter = cityQuery ?? userProfile?.city ?? '';

  return (
    <div className="container mx-auto p-4 md:py-8">
      <header className="mb-4 text-center md:mb-8">
        <h1 className="mb-2 hidden items-center justify-center text-3xl font-bold font-headline md:flex md:text-4xl">
          <UsersRound className="mr-3 size-8 text-primary" />
          Squads
        </h1>
        <p className="text-lg text-muted-foreground">
          Find your people. Meet regularly.
        </p>
      </header>

      <InlineFilters
        className="mt-2"
        mode="squads"
        wallCategories={wallCategories}
        defaultCity={userProfile?.city ?? undefined}
        country={userProfile?.country ?? undefined}
      />

      <GroupList
        filterType="recurring"
        cityFilter={cityFilter}
        initialGroups={initialGroups}
      />
    </div>
  );
}
