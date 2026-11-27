'use client';

import { useCallback, useEffect, useState } from 'react';

export interface UseInViewOptions {
  /** Stop observing after the first intersection. Defaults to false (infinite scroll). */
  once?: boolean;
  /** Grows or shrinks the trigger area, e.g. '0px 0px 400px 0px' to fire early. */
  rootMargin?: string;
  threshold?: number;
}

/**
 * Whether an element is in the viewport. Returns a callback ref (works with elements that
 * mount later) and the flag. Without IntersectionObserver it reports `false`, so callers keep a
 * manual fallback (ListGrid's "Load more" button).
 */
export function useInView<T extends Element = HTMLDivElement>({
  once = false,
  rootMargin,
  threshold,
}: UseInViewOptions = {}): [(element: T | null) => void, boolean] {
  const [element, setElement] = useState<T | null>(null);
  const [inView, setInView] = useState(false);
  const ref = useCallback((node: T | null) => setElement(node), []);

  useEffect(() => {
    if (!element || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        if (entry.isIntersecting) {
          setInView(true);
          if (once) observer.disconnect();
        } else if (!once) {
          setInView(false);
        }
      },
      { rootMargin, threshold }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, once, rootMargin, threshold]);

  return [ref, inView];
}
