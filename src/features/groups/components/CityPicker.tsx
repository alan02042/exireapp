// src/features/groups/components/CityPicker.tsx
'use client';

import { useEffect, useRef, useState } from 'react';
import { useDebouncedCallback } from 'use-debounce';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import {
  Command, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem
} from '@/components/ui/command';
import { Loader2, MapPin, Crosshair } from 'lucide-react';
import { toAlpha2 } from '@/lib/country';
import { ensurePlacesLoaded } from '@/lib/google-maps';

// If TS complains about `google`, either install @types/google.maps or add:
// declare const google: any;

type Prediction = { description: string; place_id: string };

function normalizeCityLabel(full: string) {
  return full.split(',')[0]?.trim() || full;
}

export default function CityPicker({ country }: { country?: string }) {
  const router = useRouter();
  const sp = useSearchParams();
  const initial = sp.get('city') || '';
  const [input, setInput] = useState(initial);
  const [preds, setPreds] = useState<Prediction[]>([]);
  const [loading, setLoading] = useState(false);
  const serviceRef = useRef<google.maps.places.AutocompleteService | null>(null);
  const countryCode = toAlpha2(country)?.toLowerCase();

  // Init Places
  useEffect(() => {
    let mounted = true;
    ensurePlacesLoaded()
      .then(() => {
        if (!mounted) return;
        // @ts-ignore
        serviceRef.current = new google.maps.places.AutocompleteService();
      })
      .catch(console.error);
    return () => { mounted = false; };
  }, []);

  // Debounced predictions
  const fetchPredictions = useDebouncedCallback((q: string) => {
    if (!serviceRef.current || !q) { setPreds([]); return; }
    setLoading(true);
    serviceRef.current.getPlacePredictions(
      {
        input: q,
        types: ['(cities)'],
        componentRestrictions: countryCode ? { country: countryCode } : undefined,
      },
      (results) => {
        setPreds((results || []).map(r => ({ description: r.description, place_id: r.place_id! })));
        setLoading(false);
      }
    );
  }, 200);

  useEffect(() => { fetchPredictions(input); }, [input, fetchPredictions]);

  const applyCity = (label: string | undefined) => {
    const q = new URLSearchParams(sp.toString());
    if (!label) q.delete('city');
    else q.set('city', normalizeCityLabel(label));
    router.replace(`?${q.toString()}`, { scroll: false });
  };

  const handleLocateMe = async () => {
    try {
      setLoading(true);
      await ensurePlacesLoaded(); // ✅ single loader
      await new Promise<GeolocationPosition>((res, rej) =>
        navigator.geolocation.getCurrentPosition(res, rej, {
          enableHighAccuracy: true,
          timeout: 10000,
        })
      ).then(async (pos) => {
        // @ts-ignore
        const geocoder = new google.maps.Geocoder();
        const { latitude: lat, longitude: lng } = pos.coords;
        const { results } = await geocoder.geocode({ location: { lat, lng } }).then(r => r);
        const cityComp =
          results?.flatMap(r => r.address_components).find(c => c.types.includes('locality')) ||
          results?.flatMap(r => r.address_components).find(c => c.types.includes('postal_town'));
        const name = cityComp?.long_name;
        if (name) {
          setInput(name);
          applyCity(name);
        }
      });
    } catch (e) {
      console.warn('Locate me failed', e);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="p-0">
      <div className="px-3 py-2 flex items-center justify-between">
        <Button variant="ghost" size="sm" className="gap-2" onClick={handleLocateMe} disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Crosshair className="h-4 w-4" />}
          Locate me
        </Button>
        <Button variant="ghost" size="sm" onClick={() => { setInput(''); applyCity(undefined); }}>
          Clear
        </Button>
      </div>
      <Command>
        <CommandInput value={input} onValueChange={setInput} placeholder="Search a city…" />
        <CommandList>
          <CommandEmpty>{loading ? 'Loading…' : 'No results.'}</CommandEmpty>
          <CommandGroup>
            {preds.map((p) => (
              <CommandItem key={p.place_id} onSelect={() => applyCity(p.description)}>
                <MapPin className="h-4 w-4 mr-2" />
                {p.description}
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
    </div>
  );
}
