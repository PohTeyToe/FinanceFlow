import { settle } from '../engine/target/machine.js'
import { OPENING, dollars, run } from './tape.js'
import limits from '../engine/target/gateway.json' with { type: 'json' }

export const { timeout:TIMEOUT, wait:WAIT, message:MESSAGE } = limits
// Seconds. Taps land on whole seconds and the lock ends on a half, so they never tie.
export const LAST = 30
export const END = LAST + 1
export const MAX_TAPS = 4
export const MAX_OTHERS = 5
export const PRICE = 6000
// What the app does when no answer comes back: ask the bank, send the same key again, or send no key.
export const APPS = { Q:'Asks the bank', A:'Same key', _:'No key' }
export const EXAMPLES = {
  'Same words':'Q,12,4,0.11.16',
  'Slow bank':'Q,12,0,0',
  'Never sent':'Q,29,5,11.16.17',
  'Paid twice':'_,12,4,0.11.16'
}
const DEFAULT = EXAMPLES['Same words']
// The app's own words for a payment it's still asking about, and for both answers.
export const SAYS = Object.fromEntries(Object.entries(limits.says).map(([name, text]) => [name, text.replace('%s', '$'+(PRICE / 100).toFixed(2)+' transfer')]))

export const clock = t => '0:'+String(Math.floor(t)).padStart(2, '0')+(t % 1 ? '.5' : '')

export function readGateway(code = '') {
  const [, key, lock, others, taps] = /^([QA_]),(\d{1,2}),(\d),(\d{1,2}(?:\.\d{1,2})*)$/.exec(code) ?? []
  const settings = key && { key, lock:+lock, others:+others, taps:taps.split('.').map(Number) }
  return settings && valid(settings) ? settings : readGateway(DEFAULT)
}

function valid({ key, lock, others, taps }) {
  const within = (n, max) => Number.isInteger(n) && n >= 0 && n <= max
  return Object.hasOwn(APPS, key) && within(lock, LAST - 1) && within(others, MAX_OTHERS) && Array.isArray(taps)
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

// Every call goes phone, gateway, bank. The Cafe's account row is locked until `free`, so a payment
// that gets through waits there. The other customers all pay the Cafe at 0:00.
export function timedOut(settings) {
  if (!valid(settings)) throw RangeError('Invalid gateway settings')
  const { key, lock, others, taps:times } = settings, free = lock + .5, asks = key === 'Q'
  const gate = breaker(limits), trace = [], frames = [], waiting = []
  const taps = times.map((at, i) => ({ number:i + 1, at }))
  // Jo's calls in the order the app makes them, the ones that reached the bank, and what the app shows.
  const calls = [], arrived = [], shows = [{ at:0, state:'ready' }]
  // The payment the app is waiting to hear about. One at a time, like the app.
  let open = null, payments = 0, opened = null
  const show = (at, state, call) => shows.push({ at, state, number:call.number, call })
  const note = (step, allowed) => trace.push(observe(gate, step, allowed))
  const record = ok => {
    const before = gate.state
    gate.record(ok)
    return before !== 'open' && gate.state === 'open'
  }
  function send(call, t) {
    if (call.number) calls.push(call)
    Object.assign(call, { at:t, breaker:gate.state, sent:gate.allow() })
    note('call', call.sent)
    if (!call.sent) return hear(call, 'refused', t)
    // A payment needs the Cafe's account. A question only waits for the payment it asks about.
    call.settled = Math.max(t, !call.asks ? free : call.payment.sent ? call.payment.settled : t)
    if (call.number) arrived.push(call)
    if (call.settled > t) return waiting.push(call)
    answer(call, t)
  }
  function answer(call, t) {
    if (record(true)) opened = t
    note('answer')
    hear(call, 'ok', t)
  }
  // What the app does with a reply, or without one.
  function hear(call, status, t) {
    Object.assign(call, { status, replied:t })
    if (!call.number) return
    if (!asks) return show(t, status === 'ok' ? 'paid' : 'error', call)
    if (status === 'ok') {
      show(t, !call.asks || call.payment.sent ? 'made' : 'cancelled', call)
      open = null
    } else if (!call.asks) {
      open.asking = true
      send({ number:call.number, asks:true, auto:true, key:call.key, payment:call }, t)
    } else {
      open.asking = false
      show(t, 'silent', call)
    }
  }
  for (let i = 0; i < others; i++) send({}, 0)
  for (let t = 0; t <= END; t += .5) {
    // Time limits first, then the breaker's own clock, then new calls.
    const late = waiting.filter(call => call.at + TIMEOUT === t)
    for (const call of late) {
      waiting.splice(waiting.indexOf(call), 1)
      if (record(false)) opened = t
      note('timeout')
      hear(call, 'late', t)
    }
    if (gate.state === 'open' && t === opened + WAIT) {
      gate.test()
      note('test')
      // Both happen in the same second. The generated test sends these a moment early.
      for (const call of late) call.tied = true
    }
    for (const call of waiting.filter(call => call.settled === t)) {
      waiting.splice(waiting.indexOf(call), 1)
      answer(call, t)
    }
    for (const tap of taps) if (tap.at === t) {
      const last = shows.at(-1)
      // The app has no Pay button while it asks, and Jo stops once it says the payment went through.
      if (asks && last.state === 'made') tap.idle = 'made'
      else if (open?.asking) tap.idle = 'waiting'
      else if (open) {
        open.asking = true
        show(t, 'checking', tap)
        send({ number:tap.number, asks:true, key:open.key, payment:open }, t)
      } else {
        const call = { number:tap.number, key:asks ? 'ABCD'[payments++] : key }
        if (asks) open = Object.assign(call, { asking:true })
        show(t, 'waiting', call)
        send(call, t)
      }
      tap.call = calls.findLast(call => call.number === tap.number && !call.auto)
    }
    frames.push({ at:t, breaker:gate.state, seen:gate.seen, size:gate.size, left:gate.left })
  }
  // What reached transaction-service, on its Java code.
  const ledger = arrived.length ? run(settle, arrived.map(call => ({ key:call.key, amount:PRICE, asks:call.asks }))) : { events:[], paid:0 }
  arrived.forEach((call, i) => { call.receipt = ledger.events[i] })
  for (const call of calls) if (call.asks && call.status === 'ok' && (call.receipt.status === 'cancelled') === call.payment.sent) throw Error('The app and the bank disagree')
  for (const frame of frames) {
    const settled = arrived.filter(call => call.settled <= frame.at)
    frame.checking = settled.length ? settled.at(-1).receipt.wallet : OPENING
  }
  return {
    settings, free, taps, calls, frames, trace, shows, payments:ledger.paid, errors:calls.filter(call => call.status !== 'ok').length,
    path:'gateway/'+[key, lock, others, times.join('.')].join(',')
  }
}

export const frameAt = (run, t) => run.frames[t * 2]
export const paid = call => call.receipt?.status === 'paid'
export const callsAt = (run, tap) => run.calls.filter(call => call.number === tap.number)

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
export const headline = ({ settings, errors, payments, shows }) => settings.key === 'Q'
  ? count(payments, 'payment')+'. '+(['made','cancelled'].includes(shows.at(-1).state) ? 'Jo knows.' : 'Jo can’t tell.')
  : count(errors, 'error')+'. '+count(payments, 'payment')+'.'

const list = taps => (taps.length === 1 ? 'Tap ' : 'Taps ')+taps.map(tap => tap.number).join(' and ').replace(/ and (?=.* and )/g, ', ')

export function summary(run) {
  if (run.settings.key === 'Q') return asked(run)
  const { calls, payments, settings } = run
  const taken = calls.length > 1 ? 'Jo taps Pay '+calls.length+' times. ' : 'Jo taps Pay once. '
  const failed = calls.filter(call => call.status !== 'ok')
  const landed = failed.filter(paid), copies = failed.filter(call => call.sent && !paid(call)), unsent = failed.filter(call => !call.sent)
  if (!failed.length) return taken+(payments > 1 ? 'Every tap got an answer in time, and each one paid.'
    : calls.length > 1 ? 'Every tap got an answer in time. The retry key made the others copies of the first receipt.' : 'The bank answered in time, so Jo knows the payment went through.')
  const who = some => some.length < failed.length ? list(some) : some.length === 1 ? 'It' : 'They'
  const parts = [list(failed)+(failed.length === 1 ? ' gets' : ' get')+' “'+MESSAGE+'.”']
  if (landed.length) parts.push(who(landed)+' paid anyway.')
  if (copies.length) parts.push(who(copies)+' reached the bank, where the retry key turned '+(copies.length === 1 ? 'it into a copy.' : 'them into copies.'))
  if (unsent.length) parts.push(who(unsent)+' never reached the bank'+(unsent.every(call => call.breaker === 'open') ? ', because the gateway had shut.' : '.'))
  if (settings.key === 'A' && calls.length > 1 && payments) parts.push('With one key, Jo paid once.')
  return taken+parts.join(' ')
}

// Today's app: one payment at a time, then only questions until the bank has answered.
function asked({ calls }) {
  const tries = calls.filter(call => !call.asks)
  return tries.map((pay, i) => {
    const answer = calls.find(call => call.payment === pay && call.status === 'ok'), again = i ? 'Jo pays again. ' : ''
    if (pay.status === 'ok') return again+(i ? 'This time the bank answers' : 'The bank answers in time, so Jo knows the payment went through')+'.'
    const lost = pay.sent ? 'The gateway gives up on '+(i ? 'this' : 'Jo’s')+' payment, but the bank still makes it.'
      : 'The gateway turns '+(i ? 'this' : 'Jo’s')+' payment away, so the bank never sees it.'
    return again+lost+' '+(!answer ? 'The app asks what happened, but no answer gets through yet. Until one does, Jo can’t pay again by mistake.'
      : pay.sent ? 'The app asks what happened and gets the receipt.'
      : 'The app asks what happened, and the bank cancels it for good.'+(tries.length > i + 1 ? '' : ' Now Jo can safely pay again.'))
  }).join(' ')
}

export function explain(run, call) {
  const { calls, free, frames } = run
  // Jo's taps alone can't shut it the first time. The other customers' payments count too.
  const again = frames.some(frame => frame.at < call.at && frame.breaker === 'testing')
  const refused = (call.breaker !== 'open' ? 'The gateway only lets a few calls through to test the bank, and every place is taken. '
    : 'The gateway is shut for '+WAIT+' seconds because '+(again ? 'more calls timed out while it tested the bank. ' : 'too many calls timed out, other customers’ included. '))
  if (call.asks) {
    const { payment } = call, start = call.auto ? 'At '+clock(call.at)+' the app asks the bank by itself what happened to the payment. ' : 'Jo taps Check now at '+clock(call.at)+'. '
    if (call.status === 'refused') return start+refused+'The question never reaches the bank.'+(call.auto ? ' The app shows a Check now button.' : '')
    if (call.status === 'late') return start+'The bank is still busy with the payment, so the question waits for it. The gateway gives up at '+clock(call.replied)+'.'
    if (!payment.sent) return start+'The bank never got the payment, so it writes down a cancellation. No money moves, and if the payment still turns up late, the bank refuses it.'
    return start+(call.settled > call.at ? 'The question waits until the payment is done at '+clock(call.settled)+'. Then the' : 'The')
      +' bank finds the payment and returns receipt #'+call.receipt.ref+'. Asking never moves money.'
  }
  const start = 'Jo taps Pay at '+clock(call.at)+'. ', asks = run.settings.key === 'Q'
  const earlier = calls.find(other => other.number < call.number && paid(other))
  if (call.status === 'refused') return start+refused+(asks ? 'It never sends this payment, so the app asks the bank what happened.'
    : 'It answers at once with the same message, but this payment was never sent.')
  const landed = paid(call) ? 'pays '+dollars(PRICE) : 'finds the retry key already used and returns receipt #'+call.receipt.ref+', so nothing more is paid'
  // A repeat never gets to the accounts. It waits for the first payment, which holds the key.
  const copy = !paid(call)
  if (call.status === 'late') return start+'The payment reaches the bank and waits for '+(copy ? 'the first one with key A' : 'the Cafe’s account')+'. The gateway gives up at '+clock(call.replied)
    +', but the bank doesn’t. At '+clock(free)+' the transfer '+landed+'. '+(asks ? 'That reply is lost, so the app asks the bank what happened.' : 'Jo never sees that reply.')
  return start+(call.at < free ? 'The payment waits for '+(copy ? 'the first one with key A' : 'the Cafe’s account')+' until '+clock(free)+', inside the '+TIMEOUT+' seconds. It ' : (copy ? 'The first payment is done' : 'The Cafe’s account is free')+', so the bank answers at once. The transfer ')
    +landed+'.'+(!asks && paid(call) && earlier ? ' Tap '+earlier.number+' already paid, so this is another '+dollars(PRICE)+'.' : '')
}

export const idle = tap => 'Jo taps the screen at '+clock(tap.at)+', but '+(tap.idle === 'made' ? 'the app already said the payment went through. There’s nothing left to pay.'
  : 'the app is waiting for the bank and has no Pay button. Nothing is sent.')
