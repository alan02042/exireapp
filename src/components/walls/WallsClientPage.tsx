// src/components/walls/WallsClientPage.tsx
'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from '@/components/ui/card';
import {
  Handshake,
  Tent,
  Anchor,
  ArrowRight,
  Trees,
  PawPrint,
  Music,
  Car,
  Dumbbell,
  Volleyball,
  Wine,
  Accessibility,
  Grid,
  Layers2,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { WallCategory } from '@/types/wall';
import { WallPinButton } from '@/components/walls/WallPinButton';
import type { UserProfile } from '@/types/user';

const iconMap: { [key: string]: LucideIcon } = {
  'Trail Living': Trees,
  'Nature Escapes': Tent,
  'Aqua Adventures': Anchor,
  'Pet Playdates': PawPrint,
  'Festivals and Raves': Music,
  'Motor Meets': Car,
  Fitness: Dumbbell,
  Sports: Volleyball,
  'Social Circle': Wine,
  Accessible: Accessibility,
  Networking: Handshake,
  'Everything Else': Grid,
};

interface WallsClientPageProps {
  currentUser: UserProfile;
  initialWallCategories: WallCategory[];
}

export function WallsClientPage({
  initialWallCategories,
  currentUser,
}: WallsClientPageProps) {
  const categoriesToDisplay = useMemo(() => {
    const otherCategory = initialWallCategories.find(
      (cat) => cat.name === 'Other'
    );

    const categoriesExcludingOther = initialWallCategories.filter(
      (cat) => cat.name !== 'Other' && cat.name?.trim()
    );

    const pinnedSlugs = currentUser?.pinnedWallSlugs || [];

    const pinned = categoriesExcludingOther
      .filter((cat) => pinnedSlugs.includes(cat.slug))
      .sort((a, b) => a.name.localeCompare(b.name));

    const unpinned = categoriesExcludingOther
      .filter((cat) => !pinnedSlugs.includes(cat.slug))
      .sort((a, b) => a.name.localeCompare(b.name));

    return otherCategory
      ? [...pinned, ...unpinned, otherCategory]
      : [...pinned, ...unpinned];
  }, [initialWallCategories, currentUser?.pinnedWallSlugs]);

  return (
    <div className="container mx-auto p-4 md:py-8">
      <header className="mb-4 text-center md:mb-8">
        {/* H1 is hidden on mobile, visible on md+ */}
        <h1 className="hidden mb-2 items-center justify-center text-3xl font-headline font-bold md:flex md:text-4xl">
          <Layers2 className="mr-3 size-8 text-primary" />
          Walls
        </h1>

        <p className="text-lg text-muted-foreground">
          A unique space for the most popular activities.
        </p>
      </header>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3">
        {categoriesToDisplay.map((category) => {
          const IconComponent = iconMap[category.name];
          const categorySlug =
            category.slug ||
            category.name.toLowerCase().replace(/\s+/g, '-');

          return (
            <Card
              key={categorySlug}
              className="relative flex h-full flex-col overflow-hidden group"
            >
              <div className="absolute right-2 top-2 z-10 flex gap-1">
                <WallPinButton wallSlug={categorySlug} />
              </div>

              <CardHeader className="p-4 pb-3 bg-muted/50">
                <div className="flex items-center justify-center">
                  {IconComponent ? (
                    <IconComponent className="size-6 text-primary md:size-7" />
                  ) : (
                    <div
                      className="flex size-6 items-center justify-center rounded-full bg-muted font-bold text-primary md:size-7"
                      title={category.name}
                    >
                      {category.name.charAt(0).toUpperCase()}
                    </div>
                  )}
                </div>
              </CardHeader>

              {/* title ABOVE description */}
              <CardContent className="grow p-4 text-center">
                <CardTitle className="mb-2 font-headline text-[15px] md:text-lg transition-colors group-hover:text-primary">
                  {category.name}
                </CardTitle>

                <CardDescription className="text-sm md:text-base">
                  {category.description || 'No description available.'}
                </CardDescription>
              </CardContent>

              <Link href={`/walls/${categorySlug}`}>
                <div className="flex items-center justify-center border-t p-4 text-sm font-medium text-primary transition-colors group-hover:bg-accent/10">
                  Explore Wall <ArrowRight className="ml-2 size-4" />
                </div>
              </Link>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
