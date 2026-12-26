import { months as runMonths } from '../engine/target/months.js'
import { OPENING, readEvents } from './tape.js'

// Quarter hours on Jo's clock, from noon on December 31, 2026 to 11:45 PM on January 1.
// That covers midnight UTC in every time zone in use.
export const PRICE = 6000
export const LAST = 143
export const MIDNIGHT = 48
export const STEPS = ['pay','retry','look']
// Without a retry there are only two times to set.
export const stepsOf = retry => retry === 'x' ? ['pay','look'] : STEPS
export const NAMES = { pay:'Jo pays', retry:'Jo retries', look:'Jo looks' }
export const RETRIES = { x:'Never', _:'With no key', A:'With key A' }
export const SERVERS = { u:'UTC', h:'Jo’s time' }
export const CITIES = {
  'Pacific/Honolulu':'Honolulu', 'America/Los_Angeles':'Los Angeles', 'America/Toronto':'Toronto', 'America/Sao_Paulo':'São Paulo',
  'Europe/London':'London', 'Africa/Johannesburg':'Johannesburg', 'Asia/Kolkata':'Mumbai', 'Asia/Tokyo':'Tokyo', 'Pacific/Auckland':'Auckland'
}
export const DECEMBER = '2026-12', JANUARY = '2027-01'
export const MONTHS = { [DECEMBER]:'December', [JANUARY]:'January' }
export const EXAMPLES = {
  'Party at 8':'America.Toronto,u,x,32.36', 'One each month':'America.Toronto,u,_,27.29.32',
  'Empty month':'America.Toronto,u,x,4.32', 'Two answers':'America.Toronto,h,x,32.36'
}
const START = Date.UTC(2026, 11, 31, 12) / 60000

const wall = (zone, minute) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone:zone, hourCycle:'h23', year:'numeric', month:'numeric',
    day:'numeric', hour:'numeric', minute:'numeric' }).formatToParts(minute * 60000).map(p => [p.type, +p.value]))
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute) / 60000
}
// Minutes ahead of UTC over New Year. Null for a zone this browser doesn't know, or one that shifts in between.
const known = new Map()
export function offsetOf(zone) {
  if (!known.has(zone)) {
    let offset = null
    try {
      const [first, last] = [START - 840, START + (LAST + 1) * 15 + 720].map(minute => wall(zone, minute) - minute)
      if (first === last && first % 15 === 0 && first >= -720 && first <= 840) offset = first
    } catch {}
    known.set(zone, offset)
  }
  return known.get(zone)
}
// Etc/GMT+12 is twelve hours behind UTC, so its own name would mislead.
const fixed = zone => /^Etc\/GMT[+-]\d+$/.test(zone) && 'UTC'+(zone[7] === '+' ? '−' : '+')+zone.slice(8)
export const cityOf = zone => fixed(zone) || (CITIES[zone] ?? { 'America/St_Johns':'St. John’s' }[zone] ?? zone.split('/').at(-1).replaceAll('_', ' '))

export function readMonths(code = '') {
  const match = /^([A-Za-z][\w+.-]{0,60}),([uh]),([xA_]),(\d{1,3}(?:\.\d{1,3}){1,2})$/.exec(code)
  const settings = match && { zone:match[1].replaceAll('.', '/'), server:match[2], retry:match[3], times:match[4].split('.').map(Number) }
  return settings && valid(settings) ? settings : readMonths(EXAMPLES['Party at 8'])
}

function valid({ zone, server, retry, times }) {
  return /^[A-Za-z][\w+/-]{0,60}$/.test(zone) && offsetOf(zone) !== null && Object.hasOwn(SERVERS, server) && Object.hasOwn(RETRIES, retry)
    && Array.isArray(times) && times.length === stepsOf(retry).length && times.every(t => Number.isInteger(t) && t >= 0 && t <= LAST)
    && times.every((t, i) => !i || times[i - 1] < t)
}

// The steps stay in order. Moving one past another pushes it along.
export function place(times, index, slot) {
  const next = [...times]
  next[index] = Math.min(Math.max(slot, index), LAST + 1 - times.length + index)
  for (let i = index + 1; i < times.length; i++) next[i] = Math.max(next[i], next[i - 1] + 1)
  for (let i = index - 1; i >= 0; i--) next[i] = Math.min(next[i], next[i + 1] - 1)
  return next
}

// Turning the retry on puts it half an hour after the payment, or as close as the look allows.
export function withRetry({ times, ...settings }, retry) {
  const pay = times[0], look = times.at(-1)
  return { ...settings, retry, times:retry === 'x' ? [pay, look] : times.length === 3 ? times
    : place([pay, pay + 1, look], 1, Math.max(pay + 1, Math.min(pay + 2, look - 1))) }
}

const jan = slot => slot >= MIDNIGHT
export const time = slot => {
  const hour = Math.floor(slot / 4) + 12, minutes = String(slot % 4 * 15).padStart(2, '0')
  return (hour % 12 || 12)+':'+minutes+(hour % 24 < 12 ? ' AM' : ' PM')
}
export const date = slot => jan(slot) ? 'Jan 1' : 'Dec 31'
// The Transactions page: date-fns 'MMM dd, yyyy • h:mm a' in the browser's own zone.
export const listed = slot => (jan(slot) ? 'Jan 01, 2027' : 'Dec 31, 2026')+' • '+time(slot)

export function trackMonths(settings) {
  if (!valid(settings)) throw RangeError('Invalid month settings')
  const { zone, server, retry, times } = settings
  const offset = offsetOf(zone), minute = slot => START + slot * 15 - offset
  const flip = MIDNIGHT + offset / 15
  const tape = stepsOf(retry).slice(0, -1).map((name, i) => ({ name, key:i ? retry : 'A', slot:times[i], amount:PRICE }))
  const [transfers, dashboard, trend] = runMonths(OPENING, tape.map(e => e.key + e.amount).join(','),
    tape.map(e => minute(e.slot)).join(','), minute(times.at(-1)), server === 'u' ? 0 : offset).split('|')
  const events = readEvents(transfers, tape).map(e => ({ ...e, minute:minute(e.slot),
    jo:jan(e.slot) ? JANUARY : DECEMBER, bank:e.slot >= flip ? JANUARY : DECEMBER }))
  const payments = events.filter(e => e.status === 'paid')
  const sum = side => Object.fromEntries(Object.keys(MONTHS).map(month =>
    [month, payments.filter(e => e[side] === month).reduce((total, e) => total + e.amount, 0)]))
  const [month, spending, change] = dashboard.split(',')
  // The chart leaves out a month without transactions.
  const chart = Object.fromEntries(trend.split(';').map(row => row.split(',')).map(([m, cents]) => [m, +cents]))
  const look = { slot:times.at(-1), minute:minute(times.at(-1)), month:jan(times.at(-1)) ? JANUARY : DECEMBER }
  const jo = sum('jo')
  return {
    settings, offset, flip, city:cityOf(zone), events, payments, look, jo, bank:sum('bank'), chart,
    summary:{ month, spending:+spending, change:+change }, balance:events.at(-1).wallet,
    dashboardRight:month === look.month && +spending === jo[look.month],
    chartRight:Object.keys(MONTHS).every(m => (chart[m] ?? 0) === jo[m]),
    path:'month/'+[zone.replaceAll('/', '.'), server, retry, times.join('.')].join(',')
  }
}

const split = run => run.payments.length === 2 && run.payments[0].bank !== run.payments[1].bank
const disagree = run => Object.keys(MONTHS).some(m => (run.chart[m] ?? 0) !== run.bank[m])

export function headline(run) {
  const [first, second = first] = run.payments
  if (disagree(run)) return 'One bank. Two answers.'
  if (split(run)) return 'Paid twice. One in each month.'
  if (first.jo !== second.jo) return 'Paid in two months. Counted in one.'
  if (second !== first) return 'Paid twice. Both in '+MONTHS[first.bank]+'.'
  if (first.jo !== first.bank) return 'Paid in '+MONTHS[first.jo]+'. Counted in '+MONTHS[first.bank]+'.'
  if (run.look.month !== run.summary.month) return 'Jo is in '+MONTHS[run.look.month]+'. The Dashboard isn’t.'
  return 'Paid in '+MONTHS[first.jo]+'. Counted in '+MONTHS[first.bank]+'.'
}

export function boundary({ flip, city }) {
  return flip === MIDNIGHT ? 'In '+city+', the Dashboard files payments under the same month as Jo.'
    : 'In '+city+', the Dashboard files payments under January from '+time(flip)+' on '+date(flip)+'.'
}

export function explain(run) {
  const { payments, events } = run, [first, second] = payments
  const copy = events.find(e => e.status === 'repeat')
  const month = MONTHS[first.bank]
  const paid = second ? 'Jo paid at '+time(first.slot)+(date(first.slot) === date(second.slot) ? '' : ' on '+date(first.slot))+' and again at '+time(second.slot)+(date(first.slot) === date(second.slot) ? '' : ' on '+date(second.slot)) : 'Jo paid at '+time(first.slot)+' on '+date(first.slot)
  const where = disagree(run) ? 'This server keeps Jo’s time, so the chart waits for Jo’s midnight. '+paid+'.'
    : paid+(split(run) ? ', so neither month’s total shows both.' : second ? ', and both count in '+month+'.' : ', so it counts in '+month+'.')
  const again = copy ? ' The retry got a copy of receipt #'+copy.ref+', which keeps the first date.' : ''
  return boundary(run)+' '+where+again
}

// Two clocks decide the Dashboard's figure: the server's picks the month, and UTC decides which payments are in it.
export const meaning = ({ summary }) => 'It’s '+MONTHS[summary.month]+' on the server’s clock, so “this month” means '+MONTHS[summary.month]+', with payments sorted by UTC.'
