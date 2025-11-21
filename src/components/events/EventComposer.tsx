// src/components/events/EventComposer.tsx
'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { SponsoredToggle } from './SponsoredToggle';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Loader2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

type SocialType =
  | 'google'
  | 'facebook'
  | 'instagram'
  | 'linkedin'
  | 'tiktok'
  | 'youtube'
  | 'x';

export default function EventComposer() {
  const router = useRouter();
  const { toast } = useToast();

  const [busy, setBusy] = React.useState(false);
  const [sponsored, setSponsored] = React.useState(false); // server will re-check permission

  // Minimal, schema-aligned fields
  const [name, setName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [eventDate, setEventDate] = React.useState(''); // string (YYYY-MM-DD ok)
  const [eventTime, setEventTime] = React.useState(''); // string; optional
  const [location, setLocation] = React.useState('');
  const [city, setCity] = React.useState('');
  const [state, setState] = React.useState('');

  const [imageUrl, setImageUrl] = React.useState('');
  const [isFree, setIsFree] = React.useState(true);
  const [priceFrom, setPriceFrom] = React.useState<string>(''); // stored as number if provided
  const [ticketUrl, setTicketUrl] = React.useState('');
  const [websiteUrl, setWebsiteUrl] = React.useState('');

  // Simple social inputs (optional)
  const [socialType, setSocialType] = React.useState<SocialType>('instagram');
  const [socialUrl, setSocialUrl] = React.useState('');
  const [socials, setSocials] = React.useState<{ type: SocialType; url: string }[]>([]);

  const addSocial = () => {
    const u = socialUrl.trim();
    if (!u) return;
    // dedupe by type (latest wins)
    const next = socials.filter((s) => s.type !== socialType).concat({ type: socialType, url: u });
    setSocials(next);
    setSocialUrl('');
  };
  const removeSocial = (t: SocialType) =>
    setSocials((prev) => prev.filter((s) => s.type !== t));

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // light client-side checks to reduce avoidable 400s
    if (name.trim().length < 3) {
      toast({
        title: 'Title is too short',
        description: 'Use at least 3 characters.',
        variant: 'destructive',
      });
      return;
    }
    if (description.trim().length < 20) {
      toast({
        title: 'Description is too short',
        description: 'Use at least 20 characters.',
        variant: 'destructive',
      });
      return;
    }
    if (!eventDate) {
      toast({
        title: 'Date required',
        description: 'Please pick a date.',
        variant: 'destructive',
      });
      return;
    }
    if (!location.trim()) {
      toast({
        title: 'Location required',
        description: 'Please enter a location.',
        variant: 'destructive',
      });
      return;
    }
    if (!imageUrl.trim()) {
      toast({
        title: 'Cover image required',
        description: 'Please add an image URL.',
        variant: 'destructive',
      });
      return;
    }

    setBusy(true);
    try {
      // Build payload per /api/events/create schema
      const payload: any = {
        // businessId: optional; server will resolve via claims if omitted
        name: name.trim(),
        description: description.trim(),
        eventDate,
        eventTime: eventTime || undefined,
        location: location.trim(),
        city: city || undefined,
        state: state || undefined,
        imageUrl: imageUrl.trim(),
        isFree,
        priceFrom: isFree ? undefined : Number(priceFrom) || undefined,
        ticketUrl: ticketUrl || undefined,
        websiteUrl: websiteUrl || undefined,
        socials: socials.length ? socials : undefined,
        sponsored,
        // Optional categorization — keep minimal here
        activityType: undefined,
        tags: undefined,
      };

      // Attach Firebase ID token
      let headers: HeadersInit = {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      };
      try {
        const { getAuth } = await import('firebase/auth');
        const tok = await getAuth().currentUser?.getIdToken();
        if (tok) headers = { ...headers, Authorization: `Bearer ${tok}` };
      } catch {
        /* non-fatal: if you use session cookies on the server, this may still work */
      }

      const res = await fetch('/api/events/create', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        cache: 'no-store',
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.success !== true) {
        throw new Error(json?.message || 'Failed to create event.');
      }

      toast({ title: 'Event published 🎉' });
      // If your API returns { data: { id } }, route to it; otherwise go back to Explore
      const newId = json?.data?.id as string | undefined;
      if (newId) {
        // router.push(`/events/${newId}`); // if you add a detail page later
        router.push('/explore'); // fallback
      } else {
        router.push('/explore');
      }
    } catch (err: any) {
      toast({
        title: 'Could not publish',
        description: err?.message ?? 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={onSubmit} className="max-w-2xl space-y-6">
      <h1 className="text-2xl font-semibold">Create an Event</h1>

      <div className="grid grid-cols-1 gap-4">
        <div>
          <Label className="mb-1 block text-sm">Title</Label>
          <Input
            value={name}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value)}
            placeholder="Pop-up Market @ Main Street"
            required
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label className="mb-1 block text-sm">Date</Label>
            <Input
              type="date"
              value={eventDate}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                setEventDate(e.target.value)
              }
              required
            />
          </div>
          <div>
            <Label className="mb-1 block text-sm">Time</Label>
            <Input
              type="time"
              value={eventTime}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                setEventTime(e.target.value)
              }
            />
          </div>
        </div>

        <div>
          <Label className="mb-1 block text-sm">Location</Label>
          <Input
            value={location}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
              setLocation(e.target.value)
            }
            placeholder="123 King St, Vancouver"
            required
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label className="mb-1 block text-sm">City</Label>
            <Input
              value={city}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCity(e.target.value)}
              placeholder="e.g., Vancouver"
            />
          </div>
          <div>
            <Label className="mb-1 block text-sm">State / Province</Label>
            <Input
              value={state}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setState(e.target.value)}
              placeholder="e.g., BC"
            />
          </div>
        </div>

        <div>
          <Label className="mb-1 block text-sm">Cover image URL</Label>
          <Input
            value={imageUrl}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
              setImageUrl(e.target.value)
            }
            placeholder="https://…"
            required
          />
        </div>

        <div>
          <Label className="mb-1 block text-sm">Description</Label>
          <Textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Tell people what to expect…"
            className="min-h-[120px]"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex items-center gap-2">
            <input
              id="isFree"
              type="checkbox"
              checked={isFree}
              onChange={(e) => setIsFree(e.target.checked)}
            />
            <Label htmlFor="isFree" className="text-sm">
              Free event
            </Label>
          </div>
          {!isFree && (
            <div>
              <Label className="mb-1 block text-sm">Price from</Label>
              <Input
                inputMode="decimal"
                placeholder="e.g., 10"
                value={priceFrom}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setPriceFrom(e.target.value)
                }
              />
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label className="mb-1 block text-sm">Ticket URL (optional)</Label>
            <Input
              value={ticketUrl}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                setTicketUrl(e.target.value)
              }
              placeholder="https://…"
            />
          </div>
          <div>
            <Label className="mb-1 block text-sm">Website URL (optional)</Label>
            <Input
              value={websiteUrl}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                setWebsiteUrl(e.target.value)
              }
              placeholder="https://…"
            />
          </div>
        </div>

        {/* Simple 1-at-a-time social entry */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="sm:col-span-1">
            <Label className="mb-1 block text-sm">Social type</Label>
            <select
              className="h-10 w-full rounded-md border px-3 text-sm"
              value={socialType}
              onChange={(e) => setSocialType(e.target.value as SocialType)}
            >
              <option value="instagram">Instagram</option>
              <option value="facebook">Facebook</option>
              <option value="linkedin">LinkedIn</option>
              <option value="x">X (Twitter)</option>
              <option value="google">Google Business</option>
              <option value="tiktok">TikTok</option>
              <option value="youtube">YouTube</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <Label className="mb-1 block text-sm">Social URL</Label>
            <div className="flex gap-2">
              <Input
                value={socialUrl}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setSocialUrl(e.target.value)
                }
                placeholder="https://…"
              />
              <Button type="button" onClick={addSocial}>
                Add
              </Button>
            </div>
          </div>
        </div>

        {socials.length > 0 && (
          <div className="text-sm">
            <div className="mb-1 font-medium">Added socials</div>
            <ul className="flex flex-wrap gap-2">
              {socials.map((s) => (
                <li key={s.type} className="rounded-full border px-2 py-1">
                  <span className="mr-2">{s.type}</span>
                  <button
                    type="button"
                    className="underline"
                    onClick={() => removeSocial(s.type)}
                    aria-label={`Remove ${s.type}`}
                  >
                    remove
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Sponsored (client gated; server double-checks) */}
        <div className="pt-2">
          <SponsoredToggle value={sponsored} onChange={setSponsored} />
        </div>
      </div>

      <Button type="submit" className="rounded-[12px]" disabled={busy}>
        {busy ? (
          <>
            <Loader2 className="mr-2 size-4 animate-spin" />
            Publishing…
          </>
        ) : (
          'Publish'
        )}
      </Button>
    </form>
  );
}
