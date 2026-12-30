import { useSyncExternalStore } from 'react';

const listen = (f: () => void) => {
  document.addEventListener('visibilitychange', f);
  return () => document.removeEventListener('visibilitychange', f);
};

/** The browser tab is behind another one */
export const usePageHidden = (): boolean =>
  useSyncExternalStore(
    listen,
    () => document.hidden,
    () => false,
  );
