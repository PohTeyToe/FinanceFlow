import { useSyncExternalStore } from 'react';

type Loss = boolean | 'late';
let armed: Loss = false;
export function armLoss(lose: Loss) { armed = lose; }
export const startingExample = () => armed === 'late';
export function takeLoss() {
  const lost = armed;
  armed = false;
  return lost;
}

// Only the adapter in the tab running the example can put its boat in the fog.
// A reload has no animation state. The regular journal recovers the payment.
let example: { key: string; phase: 'sailing' | 'fog' } | undefined;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function showExample(next: typeof example) {
  example = next;
  listeners.forEach(listener => listener());
}
export function useExample() {
  return useSyncExternalStore(subscribe, () => example);
}
