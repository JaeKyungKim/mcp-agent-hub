import { useEffect, useRef, useState } from 'react';

/** The width of an element, measured — for what cannot be said with a media query. `first` is taken until it has been measured. */
export function useWidth<E extends HTMLElement = HTMLDivElement>(first = 1000) {
  const ref = useRef<E>(null);
  const [width, setWidth] = useState(first);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const seen = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return [ref, width] as const;
}
