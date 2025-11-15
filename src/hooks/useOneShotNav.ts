// src/hooks/useOneShotNav.ts
import { useRef, useCallback } from "react";

/**
 * Fire a navigation function only once per component mount.
 * Guards against accidental multiple redirects or undefined calls.
 */
export function useOneShotNav() {
  const firedRef = useRef(false);

  return useCallback((fn?: () => void) => {
    if (firedRef.current) return;
    firedRef.current = true;

    if (typeof fn === "function") {
      fn();
    } else {
      if (process.env.NODE_ENV !== "production") {
        // eslint-disable-next-line no-console
        console.warn("[useOneShotNav] Expected a function, received:", fn);
      }
    }
  }, []);
}
