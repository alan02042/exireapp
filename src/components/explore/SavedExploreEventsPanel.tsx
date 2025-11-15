//src/components/explore/SavedExploreEventsPanel.tsx
'use client';
import Link from 'next/link';
import Image from 'next/image';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { ExternalLink, Loader2, Trash2, Info } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useSavedExploreEvents } from './hooks/useSavedExploreEvents';
import { cn } from '@/lib/utils';

function formatMaybeDate(v?: any) {
  if (!v) return '';
  const d = new Date(v);
  return isNaN(+d) ? '' : d.toLocaleDateString();
}

export function SavedExploreEventsPanel({ variant = 'card', className }: { variant?: 'card'|'popover'; className?: string; }) {
  const { authReady, user, loadingSaved, savedRows, handleUnsave } = useSavedExploreEvents();
  const router = useRouter();

  const body = !authReady ? (
    <div className="flex items-center justify-center p-4">
      <Loader2 className="h-6 w-6 animate-spin text-primary" />
      <span className="ml-2">Checking your account…</span>
    </div>
  ) : !user ? (
    <div className={cn('text-center p-6 border-2 border-dashed border-muted-foreground/30 rounded-lg', variant==='popover' && 'p-4')}>
      <p className="text-muted-foreground mb-4 text-md">Sign in to save events and revisit them later.</p>
      <Button variant="outline" asChild><Link href="/auth/login">Sign in</Link></Button>
    </div>
  ) : loadingSaved ? (
    <div className="flex items-center justify-center p-4">
      <Loader2 className="h-6 w-6 animate-spin text-primary" />
      <span className="ml-2">Loading saved events…</span>
    </div>
  ) : savedRows.length === 0 ? (
    <div className={cn('text-center border-2 border-dashed border-muted-foreground/30 rounded-lg', variant==='card' ? 'p-6' : 'p-4')}>
      <p className="text-muted-foreground mb-4 text-md">You haven&apos;t saved any events for later.</p>
      <Button variant="outline" asChild>
        <Link href="/explore"><Info className="mr-2 h-5 w-5" /> Find Events</Link>
      </Button>
    </div>
  ) : (
    <ul className="space-y-3">
      {savedRows.map(({ id, display }) => (
        <li key={id} className="border p-3 sm:p-4 rounded-lg shadow-sm bg-card hover:shadow-md transition-shadow flex items-center space-x-3 sm:space-x-4">
          <div className="relative w-16 h-16 sm:w-20 sm:h-20 rounded-md overflow-hidden bg-muted shrink-0">
            <Image
              src={display.imageUrl || `https://placehold.co/200x200.png?text=${display.name.substring(0,1)}`}
              alt={display.name}
              fill
              style={{ objectFit: 'cover' }}
              sizes="(max-width: 640px) 4rem, 5rem"
            />
          </div>
          <div className="flex-grow min-w-0">
            <Link href={`/events/${id}`} className="font-medium text-foreground hover:underline block truncate" title={display.name}>
              {display.name}
            </Link>
            <p className="text-xs text-muted-foreground">
              {formatMaybeDate(display.eventDate)}{display.eventTime && ` • ${display.eventTime}`}
            </p>
            <p className="text-xs text-muted-foreground truncate" title={display.city || display.location || ''}>
              {display.city || display.location || ''}
            </p>
          </div>
          <div className="flex flex-col sm:flex-row space-y-2 sm:space-y-0 sm:space-x-2 shrink-0 self-start sm:self-center">
            <Button variant="ghost" size="sm" onClick={() => router.push(`/events/${id}`)} className="text-primary hover:text-primary h-8 px-2 sm:px-3">
              <ExternalLink className="mr-1 sm:mr-2 h-4 w-4" /> View
            </Button>
            <Button variant="outline" size="sm" onClick={() => handleUnsave(id)} className="h-8 px-2 sm:px-3">
              <Trash2 className="mr-1 sm:mr-2 h-4 w-4" /> Unsave
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );

  if (variant === 'card') {
    return (
      <Card className={cn('shadow-lg rounded-xl', className)}>
        <CardHeader><CardTitle className="font-headline text-lg">Your Saved Events</CardTitle></CardHeader>
        <CardContent>{body}</CardContent>
      </Card>
    );
  }
  return <div className={cn('w-[min(90vw,560px)] max-h-[70vh] overflow-auto', className)}>{body}</div>;
}
