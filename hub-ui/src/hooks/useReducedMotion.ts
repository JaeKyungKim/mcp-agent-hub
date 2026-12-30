import { useSyncExternalStore } from 'react';

const QUERY = '(prefers-reduced-motion: reduce)';
const listen = (f: () => void) => {
  const m = window.matchMedia(QUERY);
  m.addEventListener('change', f);
  return () => m.removeEventListener('change', f);
};

/** The person has asked their device for less motion */
export const useReducedMotion = (): boolean =>
  useSyncExternalStore(
    listen,
    () => window.matchMedia(QUERY).matches,
    () => false,
  );
