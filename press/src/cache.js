import { statement } from '../engine/target/machine.js'
import { OPENING, dollars, readEvents } from './tape.js'
import cache from '../engine/target/cache.json' with { type: 'json' }

// Times are in half-minute slots after Jo's first look. The timeline spans two lifetimes
// of the Redis entry, so any read can land inside or after one.
export const TTL = cache.ttlMinutes * 2
export const LAST = TTL * 2
export const STEPS = ['look1','pay','look2','retry','look3']
export const NAMES = { look1:'Dashboard 1', pay:'Jo pays', look2:'Dashboard 2', retry:'Jo retries', look3:'Dashboard 3' }
const DEFAULT = { key:'_', amount:6000, times:[0,2,3,4,7], check:true }

export const clock = slot => Math.floor(slot / 2)+':'+(slot % 2 ? '30' : '00')

export function readCache(code = '') {
  const match = /^([AB_])([1-9]\d{0,4}),(\d{1,2}(?:\.\d{1,2}){4}),([01])$/.exec(code)
  const settings = match && { key:match[1], amount:+match[2], times:match[3].split('.').map(Number), check:match[4] === '1' }
  return settings && valid(settings) ? settings : structuredClone(DEFAULT)
}

function valid({ key, amount, times, check }) {
  return /^[AB_]$/.test(key) && Number.isInteger(amount) && amount >= 1 && amount <= 99999
    && typeof check === 'boolean' && Array.isArray(times) && times.length === STEPS.length
    && times.every(t => Number.isInteger(t) && t >= 0 && t <= LAST)
    && new Set(times).size === times.length && times[1] < times[3]
}

// Move one step to the nearest free slot in a direction. The retry stays after the payment.
export function move(times, index, direction) {
  let slot = times[index]
  do slot += direction
  while (times.includes(slot))
  const next = times.with(index, slot)
  return slot >= 0 && slot <= LAST && next[1] < next[3] ? next : null
}

// Jo has one account, so the summary's total is Checking. Spending counts the Cafe
// payments, which go to someone else's account.
const summary = state => ({ total:state.checking, spending:state.spent })

// Jo pays the Cafe with key A and the reply is lost. Jo opens the Dashboard three times
// and retries once. Each read is GET /api/analytics/summary, which Redis keeps per user.
export function cachedTotal(settings) {
  if (!valid(settings)) throw RangeError('Invalid cached total settings')
  const { key, amount, times, check } = settings
  const order = STEPS.map((name, i) => ({ name, at:times[i] })).sort((a, b) => a.at - b.at)
  const tape = [{ note:'Cafe', key:'A', amount }]
  let events = replay(tape), retried = false
  const state = { checking:OPENING, spent:0 }
  const steps = [], entries = []
  let entry = null
  for (const { name, at } of order) {
    if (name === 'pay' || name === 'retry') {
      // Jo retries unless a Dashboard since the payment already showed it.
      if (name === 'retry') {
        retried = !check || !steps.some(s => s.read && s.shown.spending > 0)
        if (!retried) {
          steps.push({ name, at, key, amount, status:'skipped', checking:state.checking })
          continue
        }
        tape.push({ note:'Cafe', key, amount })
        events = replay(tape)
      }
      const event = events[name === 'pay' ? 0 : 1]
      if (event.status === 'paid') {
        state.checking = event.wallet
        state.spent += amount
      }
      steps.push({ name, at, ...event, checking:state.checking })
      continue
    }
    const hit = entry !== null && at < entry.expires
    // A miss runs the summary queries and writes a new entry. Redis drops the old one at its TTL.
    if (!hit) {
      entry = { written:at, expires:at + TTL, end:Math.min(at + TTL, LAST), value:summary(state) }
      entries.push(entry)
    }
    steps.push({ name, at, read:true, hit, written:entry.written, expires:entry.expires,
      shown:{ ...entry.value }, live:summary(state) })
  }
  const [first, retry] = events
  const looks = steps.filter(s => s.read)
  return {
    settings, events, steps, looks, entries, first, retry, retried,
    paid:events.filter(e => e.status === 'paid').length,
    stale:looks.filter(s => s.shown.total !== s.live.total),
    total:OPENING - state.checking, balance:state.checking, ttl:TTL,
    operation:'cache', path:'cache/'+key+amount+','+times.join('.')+','+(check ? 1 : 0)
  }
}

function replay(tape) {
  const code = tape.map(e => e.key + e.amount).join(',')
  return readEvents(statement(OPENING, code, tape.map(e => e.note).join(',')), tape)
}

const times = n => ['nothing','once','twice'][n]

export function headline({ paid }) {
  return paid ? 'Jo paid the Cafe '+times(paid)+'.' : 'Jo paid the Cafe nothing.'
}

export function explain(run) {
  const { first, retry, retried, steps, settings } = run
  const minutes = cache.ttlMinutes+' minute'+(cache.ttlMinutes === 1 ? '' : 's')
  const lastLook = steps.filter(s => s.read && s.at < settings.times[3]).at(-1)
  if (first.status === 'short') return 'The first try is more than Checking holds, so nothing reaches the Cafe and every Dashboard shows '+dollars(OPENING)+'.'
  if (!retried) return 'The Dashboard at '+clock(lastLook.at)+' shows '+dollars(lastLook.shown.total)+(lastLook.hit ? ', saved at '+clock(lastLook.written) : '')
    +'. Jo sees the payment and doesn’t retry.'
  const stale = steps.find(s => s.read && s.at > settings.times[1] && s.at < settings.times[3] && s.shown.spending === 0)
  const why = !settings.check ? 'Jo retries without checking.'
    : stale ? 'The Dashboard at '+clock(stale.at)+' still shows the '+dollars(stale.shown.total)+' Redis saved at '+clock(stale.written)+', so Jo retries.'
    : 'Jo hasn’t opened the Dashboard since paying, so Jo retries.'
  if (retry.status === 'repeat') return why+' Key A returns receipt #'+retry.ref+', so the retry costs nothing.'
  if (retry.status === 'short') return why+' Checking can’t cover a second payment, so the retry fails for low funds.'
  return why+' The retry is a second payment.'+(stale ? ' No payment clears the entry. It lasts '+minutes+'.' : '')
}
