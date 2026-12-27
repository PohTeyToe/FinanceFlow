// Shared Timed out examples: the browser runs them, and the PostgreSQL suite replays them in real
// time through the gateway and transaction-service.
import { EXAMPLES, breaker, observe, readGateway, timedOut } from '../src/gateway.js'
import limits from '../engine/target/gateway.json' with { type: 'json' }

export const gatewayRuns = [
  ...Object.values(EXAMPLES),
  '_,20,4,0.5.16.17', 'A,20,5,15.16.17.18', '_,29,5,15.16.17.25', '_,3,5,0.1.4', 'A,12,4,0.11.16',
  // The app asks while the payment is still waiting, more than once, and after nothing was sent.
  'Q,29,5,5.16.27', 'Q,20,4,5.16', 'Q,3,5,0.2.5', 'Q,29,5,11.16'
].map(code => timedOut(readGateway(code)))

// A repeatable stream of numbers from 0 to 1.
export function dice(seed) {
  return () => {
    seed = Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0
    const mixed = Math.imul(seed ^ seed >>> 13, 0x297a2d39)
    return ((mixed ^ mixed >>> 16) >>> 0) / 2 ** 32
  }
}

export function anyRun(roll) {
  const pick = n => Math.floor(roll() * n)
  const taps = [...new Set(Array.from({ length:1 + pick(4) }, () => pick(31)))].sort((a, b) => a - b)
  return timedOut({ key:'QA_'[pick(3)], lock:pick(30), others:pick(6), taps })
}

// Longer and stranger than any timeline: calls, time limits, answers and breaker tests at random.
export function anyTrace(roll) {
  const gate = breaker(limits), trace = []
  const answers = roll()
  let waiting = 0
  for (let i = 0; i < 80; i++) {
    const n = roll()
    let step = n < .5 || !waiting ? 'call' : roll() < answers ? 'answer' : 'timeout', allowed
    if (gate.state === 'open' && roll() < .3) step = 'test'
    if (step === 'test') gate.test()
    else if (step === 'call') { allowed = gate.allow(); waiting += +allowed }
    else { waiting--; gate.record(step === 'answer') }
    trace.push(observe(gate, step, allowed))
  }
  return trace
}
