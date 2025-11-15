//src/components/walls/WallsClientPage.tsx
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
  Handshake, Tent, Anchor, ArrowRight, Trees, PawPrint,
  Music, Car, Dumbbell, Volleyball, Wine, Accessibility, Grid,
  Layers2
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { WallCategory } from '@/types/wall';
import { WallPinButton } from '@/components/walls/WallPinButton';
import type { UserProfile } from '@/types/user'

const iconMap: { [key: string]: LucideIcon } = {
  'Trail Living': Trees,
  'Nature Escapes': Tent,
  'Aqua Adventures': Anchor,
  'Pet Playdates': PawPrint,
  'Festivals and Raves': Music,
  'Motor Meets': Car,
  'Fitness': Dumbbell,
  'Sports': Volleyball,
  'Social Circle': Wine,
  'Accessible': Accessibility,
  'Networking': Handshake,
  'Everything Else': Grid,
};

interface WallsClientPageProps {
  currentUser: UserProfile;
  initialWallCategories: WallCategory[];
}

export function WallsClientPage({ initialWallCategories, currentUser }: WallsClientPageProps) {

  const otherCategory = initialWallCategories.find(cat => cat.name === 'Other');
  const categoriesExcludingOther = initialWallCategories.filter(
    cat => cat.name !== 'Other' && cat.name?.trim()
  );

  const categoriesToDisplay = useMemo(() => {
    const pinnedSlugs = currentUser?.pinnedWallSlugs || [];

    const pinned = categoriesExcludingOther
      .filter(cat => pinnedSlugs.includes(cat.slug))
      .sort((a, b) => a.name.localeCompare(b.name));

    const unpinned = categoriesExcludingOther
      .filter(cat => !pinnedSlugs.includes(cat.slug))
      .sort((a, b) => a.name.localeCompare(b.name));

    return otherCategory ? [...pinned, ...unpinned, otherCategory] : [...pinned, ...unpinned];
  }, [initialWallCategories, currentUser?.pinnedWallSlugs]);

  return (
    <div className="container mx-auto px-4 py-4 md:py-8">
      <header className="mb-4 md:mb-8 text-center">
        {/* H1 is hidden on mobile, visible on md+ */}
        <h1 className="hidden md:flex text-3xl md:text-4xl font-bold font-headline mb-2 items-center justify-center">
          <Layers2 className="w-8 h-8 mr-3 text-primary" />
          Walls
        </h1>

        <p className="text-lg text-muted-foreground">
          A unique space for the most popular activities.
        </p>
      </header>

      <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
        {categoriesToDisplay.map((category) => {
          const IconComponent = iconMap[category.name];
          const categorySlug = category.slug || category.name.toLowerCase().replace(/\s+/g, '-');

          return (
            <Card key={categorySlug} className="h-full flex flex-col group overflow-hidden relative">
              <div className="absolute top-2 right-2 flex gap-1 z-10">
                <WallPinButton wallSlug={categorySlug} />
              </div>

              <CardHeader className="bg-muted/50 p-4 pb-3">
                <div className="flex items-center justify-center">
                  {IconComponent ? (
                    <IconComponent className="h-6 w-6 md:h-7 md:w-7 text-primary" />
                  ) : (
                    <div
                      className="h-6 w-6 md:h-7 md:w-7 flex items-center justify-center rounded-full bg-muted text-primary font-bold"
                      title={category.name}
                    >
                      {category.name.charAt(0).toUpperCase()}
                    </div>
                  )}
                </div>
              </CardHeader>
              {/* title ABOVE description */}
              <CardContent className="flex-grow p-4 text-center">
                  <CardTitle className="text-[15px] md:text-lg font-headline mb-2 group-hover:text-primary transition-colors">
                    {category.name}
                  </CardTitle>

                  <CardDescription className="text-sm md:text-base">
                    {category.description || 'No description available.'}
                  </CardDescription>
                </CardContent>

              <Link href={`/walls/${categorySlug}`}>
                <div className="p-4 border-t text-primary flex items-center justify-center text-sm font-medium group-hover:bg-accent/10 transition-colors">
                  Explore Wall <ArrowRight className="ml-2 h-4 w-4" />
                </div>
              </Link>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
