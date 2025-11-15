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

function httpsify(u?: string | null): string | undefined {
  if (!u) return undefined;
  const s = String(u).trim();
  if (!s) return undefined;
  if (s.startsWith('http://') || s.startsWith('https://')) return s;
  return `https://${s}`;
}

export function CreateExploreEvent({ currentUser }: Props) {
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

        // When & where
        eventDate: String(fd.get('eventDate') || '').trim(),
        eventTime: String(fd.get('eventTime') || '').trim() || undefined,
        location: String(fd.get('location') || '').trim(),
        city: String(fd.get('city') || '').trim() || undefined,
        state: String(fd.get('state') || '').trim() || undefined,
        lat: asNum(fd.get('lat')),
        lng: asNum(fd.get('lng')),

        // Media
        imageUrl: httpsify(String(fd.get('imageUrl') || '').trim())!, // required

        // Monetization
        isFree,
        priceFrom,
        ticketUrl,
        websiteUrl: httpsify(String(fd.get('websiteUrl') || '').trim()),
        socials: [] as Array<{ type: string; url: string }>, // extend later

        // Categorization
        activityType: String(fd.get('activityType') || '').trim() || undefined,
        tags: tagsRaw,

        // Sponsored: server will re-check permission and ignore if not allowed
        sponsored: canCreateSponsored ? sponsored : false,
      };

      // Attach ID token
      let headers: Record<string, string> = { 'Content-Type': 'application/json' };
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
    <div className="container mx-auto px-4 py-8 max-w-2xl">
      <Card className="shadow-lg rounded-xl">
        <CardHeader>
          <CardTitle className="font-headline text-xl">Create an Event</CardTitle>
        </CardHeader>
        <CardContent>
          <form ref={formRef} onSubmit={onSubmit} className="space-y-4">
            {/* Optional: expose businessId input only if users can pick among multiple businesses */}
            {/* <Input type="hidden" name="businessId" value={someSelectedBusinessId} /> */}

            <div>
              <Label htmlFor="name">Name</Label>
              <Input id="name" name="name" placeholder="Sunset Hike" required minLength={3} maxLength={120} />
            </div>

            <div>
              <Label htmlFor="description">Description</Label>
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

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="eventDate">Date (YYYY-MM-DD)</Label>
                <Input id="eventDate" name="eventDate" placeholder="2025-06-15" required />
              </div>
              <div>
                <Label htmlFor="eventTime">Time (e.g., 07:00 PM)</Label>
                <Input id="eventTime" name="eventTime" placeholder="07:00 PM" />
              </div>
            </div>

            <div>
              <Label htmlFor="location">Location</Label>
              <Input id="location" name="location" placeholder="123 King St, Calgary" required />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <Label htmlFor="city">City</Label>
                <Input id="city" name="city" placeholder="Calgary" />
              </div>
              <div>
                <Label htmlFor="state">State/Province</Label>
                <Input id="state" name="state" placeholder="AB" />
              </div>
              <div>
                <Label htmlFor="imageUrl">Image URL</Label>
                <Input id="imageUrl" name="imageUrl" placeholder="https://…" required />
              </div>
            </div>

            {/* Optional lat/lng for map pinning */}
            {/* <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="lat">Latitude</Label>
                <Input id="lat" name="lat" type="number" step="any" />
              </div>
              <div>
                <Label htmlFor="lng">Longitude</Label>
                <Input id="lng" name="lng" type="number" step="any" />
              </div>
            </div> */}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <Label htmlFor="isFree">Is Free?</Label>
                <select id="isFree" name="isFree" className="w-full border rounded-md h-10 px-3" aria-label="Is this event free?">
                  <option value="true">Yes</option>
                  <option value="false">No</option>
                </select>
              </div>
              <div>
                <Label htmlFor="priceFrom">Price From</Label>
                <Input id="priceFrom" name="priceFrom" type="number" min={0} placeholder="0" />
              </div>
              <div>
                <Label htmlFor="activityType">Activity Type</Label>
                <Input id="activityType" name="activityType" placeholder="hiking" />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="ticketUrl">Ticket URL</Label>
                <Input id="ticketUrl" name="ticketUrl" placeholder="https://…" />
              </div>
              <div>
                <Label htmlFor="websiteUrl">Website URL</Label>
                <Input id="websiteUrl" name="websiteUrl" placeholder="https://…" />
              </div>
            </div>

            <div>
              <Label htmlFor="tags">Tags (comma separated)</Label>
              <Input id="tags" name="tags" placeholder="outdoors, evening, beginner" />
            </div>

            {/* Sponsored (client-gated; server double-checks) */}
            <div className="pt-2">
              <SponsoredToggle value={sponsored} onChange={setSponsored} />
              {!canCreateSponsored && (
                <p className="text-xs text-muted-foreground mt-1">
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
