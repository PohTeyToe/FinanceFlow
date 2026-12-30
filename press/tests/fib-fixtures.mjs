// Shared Fib runs: the browser checks these answers and the PostgreSQL suite sends them through assistant-service.
import { EXAMPLES, readFib, tellFib } from '../src/fib.js'

export const fibRuns = [
  ...Object.values(EXAMPLES),
  // The truth: with every receipt, with one, on the second try, never proven and without a lookup.
  'cbt,c6000c.b2500b.t4500t', 'cbt,c6000c.b2500n', 'cbt,c6000n,c6000c', 'cbt,c6000n,c6000n', '0,c6000c',
  // A receipt from another payment, one the AI never looked up, and a fake next to a real one.
  'cbt,x90000c', 'b,c6000c,c6000b', 'cb,c6000c.t4500t', 'ct,x90000f.t4500t.c6100n', 't,t4500t.t4500t.b1t',
  // One payment said twice, and notes that say the same thing twice.
  'cbt,c6000c.c6000c', 'cbt,c6000c.x1f.x2f',
  // Sent back with a made-up receipt, and still nothing real the second time.
  'bt,x99999f.c1n,x99999f.c6000c.b2500n', 'c,b2500b,c6000c.x1f', 'b,c6000c,c6000c', '0,x90000f.b2500n.t4500t'
].map(code => tellFib(readFib(code)))
