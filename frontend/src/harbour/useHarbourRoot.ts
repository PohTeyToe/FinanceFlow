import { useLayoutEffect } from 'react';

/** Tells the page around the harbour what is on: its shape or an account, and whose payment is on the water. */
export function useHarbourRoot(shape: string, own?: string) {
  useLayoutEffect(() => {
    const { dataset } = document.documentElement;
    dataset.harbour = shape;
    if (own) dataset.own = own;
    return () => { delete dataset.harbour; delete dataset.own; };
  }, [shape, own]);
}
