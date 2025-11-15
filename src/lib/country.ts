// src/lib/country.ts
const NAME_TO_ALPHA2: Record<string, string> = {
    canada: 'CA',
    'united states': 'US',
    'united kingdom': 'GB',
    mexico: 'MX',
    australia: 'AU',
    'new zealand': 'NZ',
    ireland: 'IE',
    india: 'IN',
    germany: 'DE',
    france: 'FR',
    spain: 'ES',
    italy: 'IT',
    portugal: 'PT',
    netherlands: 'NL',
    belgium: 'BE',
    switzerland: 'CH',
    austria: 'AT',
    sweden: 'SE',
    norway: 'NO',
    denmark: 'DK',
    finland: 'FI',
    brazil: 'BR',
    argentina: 'AR',
    chile: 'CL',
    japan: 'JP',
    korea: 'KR',
    singapore: 'SG',
    'hong kong': 'HK',
    'united arab emirates': 'AE',
    'south africa': 'ZA',
  };
  
  export function toAlpha2(country?: string): string | undefined {
    if (!country) return undefined;
    const c = country.trim();
    if (/^[A-Za-z]{2}$/.test(c)) return c.toUpperCase(); // already a code
    return NAME_TO_ALPHA2[c.toLowerCase()];
  }
  