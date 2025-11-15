'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ensurePlacesLoaded } from '@/lib/google-maps';
import { Input } from './input';
import { MapPin, ShieldAlert, Loader2 } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { cn } from '@/lib/utils';

export interface LocationDetails {
  city: string | null;
  state: string | null;
  country: string | null;
  formattedAddress: string;
}

const extractLocationDetails = (
  addressComponents: google.maps.GeocoderAddressComponent[]
): LocationDetails => {
  const getComponent = (type: string) =>
    addressComponents.find((c) => c.types.includes(type))?.long_name || null;
  const getShortComponent = (type: string) =>
    addressComponents.find((c) => c.types.includes(type))?.short_name || null;

  const city =
    getComponent('locality') ||
    getComponent('sublocality') ||
    getComponent('postal_town') ||
    getComponent('administrative_area_level_2');

  const state = getShortComponent('administrative_area_level_1');
  const country = getComponent('country');

  const parts = [city, state, country].filter(Boolean);
  const formattedAddress = parts.join(', ');

  return { city, state, country, formattedAddress };
};

export interface LocationAutocompleteProps {
  value?: string;
  onChange?: (value: string) => void;
  onLocationSelect?: (details: LocationDetails) => void;
  placeholder?: string;
  className?: string;
  initialValue?: string;
  inputId?: string;
  inputClassName?: string;
  disabled?: boolean;
}

export function LocationAutocomplete({
  value,
  onChange,
  onLocationSelect,
  placeholder = 'E.g., Calgary, AB, Canada',
  className,
  initialValue,
  inputId,
  inputClassName,
  disabled,
}: LocationAutocompleteProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const autocompleteRef = useRef<google.maps.places.Autocomplete | null>(null);

  const [inputValue, setInputValue] = useState(value ?? initialValue ?? '');
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  // keep local state in sync with controlled value
  useEffect(() => {
    const external = value ?? initialValue ?? '';
    if (external !== inputValue) setInputValue(external);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, initialValue]);

  useEffect(() => {
    let mounted = true;
    let ac: google.maps.places.Autocomplete | null = null;
  
    (async () => {
      try {
        await ensurePlacesLoaded();
        if (!mounted || !inputRef.current) return;
  
        const places = (window as any).google?.maps?.places;
        if (!places) throw new Error('Google Places not available after load');
  
        // Create a non-null local instance
        const acInst = new places.Autocomplete(inputRef.current, {
          types: ['(cities)'],
          fields: ['address_components', 'name', 'formatted_address'],
        });
  
        // Save for cleanup and external access
        ac = acInst;
        autocompleteRef.current = acInst;
  
        // Use the non-null local for listeners
        acInst.addListener('place_changed', () => {
          const place = acInst.getPlace();
          let details: LocationDetails = {
            city: null,
            state: null,
            country: null,
            formattedAddress: place?.formatted_address || place?.name || '',
          };
          if (place?.address_components) {
            details = extractLocationDetails(place.address_components);
          }
          setInputValue(details.formattedAddress);
          onChange?.(details.formattedAddress);
          onLocationSelect?.(details);
        });
  
        setReady(true);
      } catch (e: any) {
        console.error('Error creating Autocomplete:', e);
        setError(
          e?.message ||
            'Could not load the location search component. Check API key and enable Places API.'
        );
      }
    })();

    return () => {
      mounted = false;
      try {
        if (ac && (window as any).google?.maps?.event) {
          (window as any).google.maps.event.clearInstanceListeners(ac);
        }
      } catch {}
      document.querySelectorAll('.pac-container').forEach((el) => el.remove());
    };
  }, [onChange, onLocationSelect]);

  const handleBlur = () => {
    onChange?.(inputValue);
  };

  if (error) {
    return (
      <div className={cn('relative', className)}>
        <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground z-10" />
        <Input
          type="text"
          placeholder="Location search disabled"
          className={cn('pl-10', inputClassName)}
          disabled
        />
        <Alert variant="destructive" className="text-xs mt-2">
          <ShieldAlert className="h-4 w-4" />
          <AlertTitle>Location Search Error</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className={cn('relative', className)}>
      <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground z-10" />
      {!ready && (
        <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-muted-foreground" />
      )}
      <Input
        id={inputId}
        ref={inputRef}
        type="text"
        placeholder={placeholder}
        value={inputValue}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
          setInputValue(e.target.value)
        }
        onBlur={handleBlur}
        className={cn('pl-10', inputClassName)}
        onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
          if (e.key === 'Enter') e.preventDefault();
        }}
        autoComplete="off"
        spellCheck={false}
        aria-busy={!ready}
        // OPTION A (recommended): let users type while Places loads
        disabled={disabled}
        // OPTION B: keep it disabled until Places is ready
        // disabled={disabled || !ready}
      />
    </div>
  );
}

export default LocationAutocomplete;
