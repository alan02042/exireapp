// Load the Google Maps JS API (Places library) exactly once, and support the new async loader.

declare global {
  interface Window {
    __gmapsPlacesPromise?: Promise<void>;
    google?: any;
  }
}

export function ensurePlacesLoaded(): Promise<void> {
  // SSR: nothing to do
  if (typeof window === 'undefined') return Promise.resolve();

  // Already available (legacy or already imported)
  if (window.google?.maps?.places) return Promise.resolve();

  // Reuse in-flight promise
  if (window.__gmapsPlacesPromise) return window.__gmapsPlacesPromise;

  const waitForPlaces = () =>
    new Promise<void>((resolve, reject) => {
      const start = performance.now();
      const timeoutMs = 15000;

      const tick = () => {
        const g = window.google;

        // New async loader path: importLibrary becomes available first.
        if (g?.maps?.importLibrary) {
          Promise.resolve(g.maps.importLibrary('places'))
            .then(() => resolve())
            .catch(reject);
          return;
        }

        // Legacy path: the Places namespace appears directly.
        if (g?.maps?.places) {
          resolve();
          return;
        }

        if (performance.now() - start > timeoutMs) {
          reject(new Error('Google Places never became available'));
          return;
        }
        setTimeout(tick, 50);
      };

      tick();
    });

  // If another tag already added the Maps JS (from elsewhere), don’t add a second.
  const scriptAlreadyOnPage = Array.from(document.scripts).some((s) =>
    s.src?.includes('maps.googleapis.com/maps/api/js')
  );

  window.__gmapsPlacesPromise = scriptAlreadyOnPage
    ? waitForPlaces()
    : new Promise<void>((resolve, reject) => {
        const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
        if (!key) {
          reject(new Error('Missing NEXT_PUBLIC_GOOGLE_MAPS_API_KEY'));
          return;
        }

        const s = document.createElement('script');
        s.id = 'gmaps-places';
        // Using the async loader; we’ll call importLibrary('places') above.
        s.src = `https://maps.googleapis.com/maps/api/js?key=${key}&v=weekly&loading=async&libraries=places`;
        s.async = true;
        s.defer = true;
        s.onerror = () => reject(new Error('Failed to load Google Maps script'));
        s.onload = () => {
          waitForPlaces().then(resolve).catch(reject);
        };
        document.head.appendChild(s);
      });

  return window.__gmapsPlacesPromise;
}
