import type { Wire } from '../harbour/payment';

/* The sample bank has no network, so the harbour is one: a request waits here until its crate has crossed the water,
 * and the answer waits until the tug or the light has brought it home. */
interface Laid { delivered: Promise<void>; home: Promise<boolean>; posted: () => void }
const laid = new Map<string, Laid>();

export function layWire(key: string, posted: () => void): Wire {
  let deliver!: () => void, reply!: (home: boolean) => void;
  laid.set(key, {
    delivered: new Promise<void>(resolve => { deliver = resolve; }),
    home: new Promise<boolean>(resolve => { reply = resolve; }), posted,
  });
  return { deliver, reply };
}
export function takeWire(key: string) {
  const wire = laid.get(key);
  laid.delete(key);
  return wire;
}
