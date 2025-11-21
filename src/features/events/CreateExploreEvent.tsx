// src/features/events/CreateExploreEvent.tsx
'use client';

import * as React from 'react';
import type { UserProfile } from '@/types/user';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { SponsoredToggle } from '@/components/events/SponsoredToggle';
import { useClaims } from '@/lib/use-claims';

type Props = { currentUser: UserProfile };

// normalize URLs
function httpsify(u?: string | null): string | undefined {
  if (!u) return undefined;
  const s = String(u).trim();
  if (!s) return undefined;
  if (s.startsWith('http://') || s.startsWith('https://')) return s;
  return `https://${s}`;
}

export function CreateExploreEvent({ currentUser: _currentUser }: Props) {
  const { toast } = useToast();
  const { canCreateSponsored } = useClaims();

  const [submitting, setSubmitting] = React.useState(false);
  const [sponsored, setSponsored] = React.useState(false);

  const formRef = React.useRef<HTMLFormElement>(null);

  function asNum(v: FormDataEntryValue | null): number | undefined {
    if (v == null) return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);

    try {
      const fd = new FormData(e.currentTarget);

      const tagsRaw = String(fd.get('tags') || '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      const isFree = String(fd.get('isFree') || 'true') === 'true';
      const priceFrom = asNum(fd.get('priceFrom'));
      const ticketUrl = httpsify(String(fd.get('ticketUrl') || '').trim());

      // Mirror server rule: paid event must include priceFrom or ticketUrl
      if (!isFree && !priceFrom && !ticketUrl) {
        throw new Error('Paid events must include Price From or Ticket URL.');
      }

      const body = {
        name: String(fd.get('name') || '').trim(),
        description: String(fd.get('description') || '').trim(),

        // when & where
        eventDate: String(fd.get('eventDate') || '').trim(),
        eventTime: String(fd.get('eventTime') || '').trim() || undefined,
        location: String(fd.get('location') || '').trim(),
        city: String(fd.get('city') || '').trim() || undefined,
        state: String(fd.get('state') || '').trim() || undefined,
        lat: asNum(fd.get('lat')),
        lng: asNum(fd.get('lng')),

        // media
        imageUrl: httpsify(String(fd.get('imageUrl') || '').trim())!, // required

        // monetization
        isFree,
        priceFrom,
        ticketUrl,
        websiteUrl: httpsify(String(fd.get('websiteUrl') || '').trim()),
        socials: [] as Array<{ type: string; url: string }>, // extend later

        // categorization
        activityType: String(fd.get('activityType') || '').trim() || undefined,
        tags: tagsRaw,

        // sponsored: server will re-check permission and ignore if not allowed
        sponsored: canCreateSponsored ? sponsored : false,
      };

      // Attach ID token
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      try {
        const { getAuth } = await import('firebase/auth');
        const idToken = await getAuth().currentUser?.getIdToken();
        if (idToken) headers.Authorization = `Bearer ${idToken}`;
      } catch {
        // non-fatal; server will 401 if required
      }

      const res = await fetch('/api/events/create', {
        method: 'POST',
        headers,
        credentials: 'same-origin',
        cache: 'no-store',
        body: JSON.stringify(body),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.message || 'Failed to create event');
      }

      toast({ title: 'Event created', description: 'Your event has been posted.' });
      formRef.current?.reset();
      setSponsored(false);
    } catch (err: any) {
      toast({
        title: 'Create failed',
        description: err?.message || 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="container mx-auto max-w-2xl px-4 py-8">
      <Card className="rounded-xl shadow-lg">
        <CardHeader>
          <CardTitle className="font-headline text-xl">Create an Event</CardTitle>
        </CardHeader>
        <CardContent>
          <form ref={formRef} onSubmit={onSubmit} className="space-y-4">
            {/* Optional businessId if you later support multiple businesses */}
            {/* <Input type="hidden" name="businessId" value={someSelectedBusinessId} /> */}

            <div>
              <Label htmlFor="name" className="mb-1 block text-sm">
                Name
              </Label>
              <Input
                id="name"
                name="name"
                placeholder="Sunset Hike"
                required
                minLength={3}
                maxLength={120}
              />
            </div>

            <div>
              <Label htmlFor="description" className="mb-1 block text-sm">
                Description
              </Label>
              <Textarea
                id="description"
                name="description"
                placeholder="Tell people what to expect…"
                required
                minLength={20}
                maxLength={2000}
                className="min-h-[120px]"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <Label htmlFor="eventDate" className="mb-1 block text-sm">
                  Date (YYYY-MM-DD)
                </Label>
                <Input
                  id="eventDate"
                  name="eventDate"
                  placeholder="2025-06-15"
                  required
                />
              </div>
              <div>
                <Label htmlFor="eventTime" className="mb-1 block text-sm">
                  Time (e.g., 07:00 PM)
                </Label>
                <Input
                  id="eventTime"
                  name="eventTime"
                  placeholder="07:00 PM"
                />
              </div>
            </div>

            <div>
              <Label htmlFor="location" className="mb-1 block text-sm">
                Location
              </Label>
              <Input
                id="location"
                name="location"
                placeholder="123 King St, Calgary"
                required
              />
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div>
                <Label htmlFor="city" className="mb-1 block text-sm">
                  City
                </Label>
                <Input id="city" name="city" placeholder="Calgary" />
              </div>
              <div>
                <Label htmlFor="state" className="mb-1 block text-sm">
                  State/Province
                </Label>
                <Input id="state" name="state" placeholder="AB" />
              </div>
              <div>
                <Label htmlFor="imageUrl" className="mb-1 block text-sm">
                  Image URL
                </Label>
                <Input id="imageUrl" name="imageUrl" placeholder="https://…" required />
              </div>
            </div>

            {/* Optional lat/lng for map pinning */}
            {/* 
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <Label htmlFor="lat" className="mb-1 block text-sm">
                  Latitude
                </Label>
                <Input id="lat" name="lat" type="number" step="any" />
              </div>
              <div>
                <Label htmlFor="lng" className="mb-1 block text-sm">
                  Longitude
                </Label>
                <Input id="lng" name="lng" type="number" step="any" />
              </div>
            </div>
            */}

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div>
                <Label htmlFor="isFree" className="mb-1 block text-sm">
                  Is Free?
                </Label>
                <select
                  id="isFree"
                  name="isFree"
                  className="h-10 w-full rounded-md border px-3 text-sm"
                  aria-label="Is this event free?"
                >
                  <option value="true">Yes</option>
                  <option value="false">No</option>
                </select>
              </div>
              <div>
                <Label htmlFor="priceFrom" className="mb-1 block text-sm">
                  Price From
                </Label>
                <Input
                  id="priceFrom"
                  name="priceFrom"
                  type="number"
                  min={0}
                  placeholder="0"
                />
              </div>
              <div>
                <Label htmlFor="activityType" className="mb-1 block text-sm">
                  Activity Type
                </Label>
                <Input
                  id="activityType"
                  name="activityType"
                  placeholder="hiking"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <Label htmlFor="ticketUrl" className="mb-1 block text-sm">
                  Ticket URL
                </Label>
                <Input id="ticketUrl" name="ticketUrl" placeholder="https://…" />
              </div>
              <div>
                <Label htmlFor="websiteUrl" className="mb-1 block text-sm">
                  Website URL
                </Label>
                <Input id="websiteUrl" name="websiteUrl" placeholder="https://…" />
              </div>
            </div>

            <div>
              <Label htmlFor="tags" className="mb-1 block text-sm">
                Tags (comma separated)
              </Label>
              <Input
                id="tags"
                name="tags"
                placeholder="outdoors, evening, beginner"
              />
            </div>

            {/* Sponsored (client-gated; server double-checks) */}
            <div className="pt-2">
              <SponsoredToggle value={sponsored} onChange={setSponsored} />
              {!canCreateSponsored && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Only admins or accounts with sponsored capability can enable this.
                </p>
              )}
            </div>

            <div className="flex justify-end">
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Posting…' : 'Post Event'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
