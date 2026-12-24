import { settle } from '../engine/target/machine.js'
import { OPENING, dollars, run } from './tape.js'
import limits from '../engine/target/gateway.json' with { type: 'json' }

export const { timeout:TIMEOUT, wait:WAIT, message:MESSAGE, shown:SHOWN } = limits
// Seconds. Taps land on whole seconds and the lock ends on a half, so they never tie.
export const LAST = 30
export const END = LAST + 1
export const MAX_TAPS = 4
export const MAX_OTHERS = 5
export const PRICE = 6000
export const EXAMPLES = {
  'Same words':'_,12,4,0.11.16',
  'Slow bank':'_,12,0,0.11',
  'Never sent':'_,12,5,11.14.16',
  'One key':'A,12,4,0.11.16'
}
const DEFAULT = EXAMPLES['Same words']

export const clock = t => '0:'+String(Math.floor(t)).padStart(2, '0')+(t % 1 ? '.5' : '')

export function readGateway(code = '') {
  const [, key, lock, others, taps] = /^([A_]),(\d{1,2}),(\d),(\d{1,2}(?:\.\d{1,2})*)$/.exec(code) ?? []
  const settings = key && { key, lock:+lock, others:+others, taps:taps.split('.').map(Number) }
  return settings && valid(settings) ? settings : readGateway(DEFAULT)
}

function valid({ key, lock, others, taps }) {
  const within = (n, max) => Number.isInteger(n) && n >= 0 && n <= max
  return /^[A_]$/.test(key) && within(lock, LAST - 1) && within(others, MAX_OTHERS) && Array.isArray(taps)
    && taps.length >= 1 && taps.length <= MAX_TAPS && taps.every((t, i) => within(t, LAST) && (!i || t > taps[i - 1]))
}

// Resilience4j's count-based circuit breaker. The release suite runs the same calls through the
// version the gateway ships.
export function breaker({ window, minimum, trial, rate }) {
  let state = 'closed', seen = [], size = window, permits = 0
  // An open breaker keeps the answers that opened it, in a window of the same size.
  const move = next => {
    state = next
    if (next === 'open') return
    seen = []
    size = next === 'testing' ? trial : window
    permits = trial
  }
  return {
    get state() { return state },
    get seen() { return [...seen] },
    get size() { return size },
    // How many more calls a test lets through.
    get left() { return permits },
    allow() { return state === 'closed' || state === 'testing' && permits > 0 && permits-- > 0 },
    test() { move('testing') },
    record(ok) {
      // The time limit cancels the call first, which hands back its place in the test.
      if (!ok && state === 'testing') permits++
      seen = [...seen, ok].slice(-size)
      if (state === 'open' || seen.length < (state === 'testing' ? trial : minimum)) return
      const failing = seen.filter(good => !good).length / seen.length * 100 >= rate
      if (failing) move('open')
      else if (state === 'testing') move('closed')
    }
  }
}

// One step for the comparison with Resilience4j.
export const observe = (gate, step, allowed) =>
  ({ step, allowed, state:gate.state, calls:gate.seen.length, failed:gate.seen.filter(ok => !ok).length })

// Every tap goes phone, gateway, bank. The Cafe's account row is locked until `free`, so a payment
// that gets through waits there. The other customers all pay the Cafe at 0:00.
export function timedOut(settings) {
  if (!valid(settings)) throw RangeError('Invalid gateway settings')
  const { key, lock, others, taps:times } = settings, free = lock + .5
  const gate = breaker(limits), trace = [], frames = [], waiting = []
  const taps = times.map((at, i) => ({ number:i + 1, at }))
  const calls = [...Array.from({ length:others }, () => ({ at:0 })), ...taps]
  let opened = null, arrived = 0
  const note = (step, allowed) => trace.push(observe(gate, step, allowed))
  const record = ok => {
    const before = gate.state
    gate.record(ok)
    return before !== 'open' && gate.state === 'open'
  }
  for (let t = 0; t <= END; t += .5) {
    // Time limits first, then the breaker's own clock, then new calls.
    const late = waiting.filter(call => call.at + TIMEOUT === t)
    for (const call of late) {
      waiting.splice(waiting.indexOf(call), 1)
      Object.assign(call, { status:'late', replied:t })
      if (record(false)) opened = t
      note('timeout')
    }
    if (gate.state === 'open' && t === opened + WAIT) {
      gate.test()
      note('test')
      // Both happen in the same second. The generated test sends these a moment early.
      for (const call of late) call.tied = true
    }
    if (t === free) for (const call of waiting.splice(0)) {
      Object.assign(call, { status:'ok', replied:t })
      if (record(true)) opened = t
      note('answer')
    }
    for (const call of calls) if (call.at === t) {
      call.breaker = gate.state
      call.sent = gate.allow()
      note('call', call.sent)
      if (!call.sent) { Object.assign(call, { status:'refused', replied:t }); continue }
      call.settled = Math.max(t, free)
      if (call.number) call.order = arrived++
      if (t < free) { waiting.push(call); continue }
      Object.assign(call, { status:'ok', replied:t })
      if (record(true)) opened = t
      note('answer')
    }
    frames.push({ at:t, breaker:gate.state, seen:gate.seen, size:gate.size, left:gate.left })
  }
  // The payments that reached transaction-service, on its Java code.
  const ledger = arrived ? run(settle, Array.from({ length:arrived }, () => ({ key, amount:PRICE }))) : { events:[], paid:0 }
  for (const tap of taps) if (tap.sent) tap.receipt = ledger.events[tap.order]
  for (const frame of frames) {
    const settled = taps.filter(tap => tap.sent && tap.settled <= frame.at)
    frame.checking = settled.length ? settled.at(-1).receipt.wallet : OPENING
  }
  return {
    settings, free, taps, frames, trace, payments:ledger.paid, errors:taps.filter(tap => tap.status !== 'ok').length,
    path:'gateway/'+[key, lock, others, times.join('.')].join(',')
  }
}

export const frameAt = (run, t) => run.frames[t * 2]
export const paid = tap => tap.receipt?.status === 'paid'

// The breaker's state over time, for the diagram.
export function bands({ frames }) {
  const bands = []
  for (const { at, breaker } of frames) {
    if (bands.at(-1)?.state !== breaker) bands.push({ state:breaker, from:at, to:at })
    bands.at(-1).to = at
  }
  return bands.map((band, i) => ({ ...band, to:bands[i + 1]?.from ?? END }))
}

const count = (n, one) => n+' '+one+(n === 1 ? '' : 's')
export const headline = ({ errors, payments }) => count(errors, 'error')+'. '+count(payments, 'payment')+'.'

const list = taps => (taps.length === 1 ? 'Tap ' : 'Taps ')+taps.map(tap => tap.number).join(' and ').replace(/ and (?=.* and )/g, ', ')

export function summary({ taps, payments, settings }) {
  const taken = taps.length > 1 ? 'Jo taps Pay '+taps.length+' times. ' : 'Jo taps Pay once. '
  const failed = taps.filter(tap => tap.status !== 'ok')
  const landed = failed.filter(paid), copies = failed.filter(tap => tap.sent && !paid(tap)), unsent = failed.filter(tap => !tap.sent)
  if (!failed.length) return taken+(payments > 1 ? 'Every tap got an answer in time, and each one paid.'
    : taps.length > 1 ? 'Every tap got an answer in time. The retry key made the others copies of the first receipt.' : 'The bank answered in time, so Jo knows the payment went through.')
  const who = some => some.length < failed.length ? list(some) : some.length === 1 ? 'It' : 'They'
  const parts = [list(failed)+(failed.length === 1 ? ' gets' : ' get')+' “'+MESSAGE+'.”']
  if (landed.length) parts.push(who(landed)+' paid anyway.')
  if (copies.length) parts.push(who(copies)+' reached the bank, where the retry key turned '+(copies.length === 1 ? 'it into a copy.' : 'them into copies.'))
  if (unsent.length) parts.push(who(unsent)+' never reached the bank'+(unsent.every(tap => tap.breaker === 'open') ? ', because the gateway had shut.' : '.'))
  if (settings.key === 'A' && taps.length > 1 && payments) parts.push('With one key, Jo paid once.')
  return taken+parts.join(' ')
}

export function explain({ taps, free, frames }, tap) {
  const start = 'Jo taps Pay at '+clock(tap.at)+'. '
  const earlier = taps.find(other => other.number < tap.number && paid(other))
  // Jo's taps alone can't shut it the first time. The other customers' payments count too.
  const again = frames.some(frame => frame.at < tap.at && frame.breaker === 'testing')
  if (tap.status === 'refused') return start+(tap.breaker !== 'open'
    ? 'The gateway only lets '+limits.trial+' payments through to test the bank, and those places are taken. '
    : (again ? 'The payments that tested the bank timed out' : 'Too many payments just timed out, other customers’ included')+', so the gateway is shut for '+WAIT+' seconds. ')
    +'It answers at once with the same message, but this payment was never sent.'
  const landed = paid(tap) ? 'pays '+dollars(PRICE) : 'finds the retry key already used and returns receipt #'+tap.receipt.ref+', so nothing more is paid'
  if (tap.status === 'late') return start+'The payment reaches the bank and waits for the Cafe’s account. The gateway gives up at '+clock(tap.replied)
    +', but the bank doesn’t. At '+clock(free)+' the transfer '+landed+'. Jo never sees that reply.'
  return start+(tap.at < free ? 'The payment waits for the Cafe’s account until '+clock(free)+', inside the '+TIMEOUT+' seconds. It ' : 'The Cafe’s account is free, so the bank answers at once. The transfer ')
    +landed+'.'+(paid(tap) && earlier ? ' Tap '+earlier.number+' already paid, so this is another '+dollars(PRICE)+'.' : '')
}
