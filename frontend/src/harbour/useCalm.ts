import { useSyncExternalStore } from 'react';

const calmQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
/** Whether this person asked for less motion. */
export function useCalm() {
  return useSyncExternalStore(
    listener => { calmQuery?.addEventListener('change', listener); return () => calmQuery?.removeEventListener('change', listener); },
    () => !!calmQuery?.matches);
}
