// src/hooks/useOnScreen.ts
import { useState, useEffect, type RefObject } from 'react';

/**
 * A custom hook to determine if a referenced element is currently visible on the screen.
 * @param ref - A React ref object attached to the element to observe.
 * @returns A boolean indicating if the element is intersecting the viewport.
 */
export const useOnScreen = (ref: RefObject<HTMLElement>): boolean => {
  const [isIntersecting, setIntersecting] = useState(false);

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        // Update our state when the observer callback fires
        setIntersecting(entry.isIntersecting);
      },
      {
        // Optional: define a root margin to trigger the intersection a bit earlier or later
        rootMargin: '0px 0px 100px 0px', // Trigger when the element is 100px from the bottom of the viewport
      }
    );

    const currentRef = ref.current;
    if (currentRef) {
      observer.observe(currentRef);
    }

    return () => {
      if (currentRef) {
        observer.unobserve(currentRef);
      }
    };
  }, [ref]); // Re-run the effect only when the ref changes

  return isIntersecting;
};
