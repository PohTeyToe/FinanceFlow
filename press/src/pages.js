import { statement } from '../engine/target/machine.js'
import { OPENING, dollars, readEvents } from './tape.js'

// Checking's earlier payments, oldest first. Every row pays the same outside account.
export const HISTORY = [['Bakery',1200],['Bus pass',2500],['Books',4000],['Flowers',1800]]
export const WHEN = ['Before page 1','Between pages','After page 2']
export const SIZES = [2,3,4]

export function readPages(code = '') {
  const match = /^([AB_])([1-9]\d{0,4}),([0-2]),([2-4])$/.exec(code)
  if (!match) return { key:'_', amount:6000, after:1, size:3 }
  return { key:match[1], amount:+match[2], after:+match[3], size:+match[4] }
}

// Like listTransactions for one account: newest first, then skip page * size rows.
function read(rows, page, size) {
  const newest = [...rows].reverse()
  return { page, total:rows.length, rows:newest.slice(page * size, page * size + size) }
}

// Jo pays the Cafe with key A and the reply is lost. Jo reads two statement pages
// and retries before, between or after them.
export function readStatement({ key, amount, after, size }) {
  if (!/^[AB_]$/.test(key)) throw RangeError('Invalid retry key')
  if (!Number.isInteger(after) || after < 0 || after > 2) throw RangeError('Invalid retry position')
  if (!SIZES.includes(size)) throw RangeError('Invalid page size')
  if (!Number.isInteger(amount) || amount < 1 || amount > 99999) throw RangeError('Invalid amount')
  const tape = [
    ...HISTORY.map(([note,cents]) => ({ actor:'history', note, key:'_', amount:cents })),
    { actor:'Jo', try:1, note:'Cafe', key:'A', amount },
    { actor:'Jo', try:2, note:'Cafe', key, amount }
  ]
  const code = tape.map(e => e.key + e.amount).join(',')
  const events = readEvents(statement(OPENING, code, tape.map(e => e.note).join(',')), tape)
  const history = events.slice(0, HISTORY.length)
  const [first, retry] = events.slice(HISTORY.length)
  const steps = [first, { read:0 }, { read:1 }]
  steps.splice(1 + after, 0, retry)
  const rows = history.filter(e => e.status === 'paid')
  const pages = []
  for (const step of steps) {
    if (step.read === undefined) {
      if (step.status === 'paid') rows.push(step)
      continue
    }
    const page = read(rows, step.read, size)
    step.page = page
    pages.push(page)
  }
  const shown = new Set()
  for (const page of pages) {
    page.again = page.rows.filter(row => shown.has(row.ref)).map(row => row.ref)
    for (const row of page.rows) shown.add(row.ref)
  }
  const cafe = [first, retry].filter(e => e.status === 'paid')
  return {
    events:[...history, ...steps.filter(step => step.read === undefined)], history, steps, pages, first, retry,
    paid:cafe.length, seen:cafe.filter(e => shown.has(e.ref)).length,
    again:rows.filter(row => pages[1].again.includes(row.ref)),
    // Rows inside the window Jo read but on neither page. Older rows are simply on page 3.
    missed:rows.filter(row => !shown.has(row.ref) && row.ref > Math.min(...shown)),
    balance:retry.wallet, size, operation:'pages', path:'pages/'+key+amount+','+after+','+size
  }
}

const times = n => ['no times','once','twice'][n]
const row = r => r.note+' '+dollars(r.amount)

export function headline({ paid }) {
  return paid ? 'Jo paid the Cafe '+times(paid)+'.' : 'Jo paid the Cafe nothing.'
}

export function explain({ first, retry, again, missed, paid, seen }, { after }) {
  if (first.status === 'short') return 'The first try is more than Checking holds, so nothing reaches the Cafe and the pages hold the four earlier payments.'
  if (retry.status === 'repeat') return 'Key A returns receipt #'+retry.ref+'. The retry adds no row, so page 2 starts where page 1 ended.'
  if (retry.status === 'short') return 'Checking can’t cover a second payment, so the retry fails for low funds and adds no row.'
  if (after === 0) return 'The retry is a second payment before Jo reads anything. Both Cafe rows are on page 1, so the pages match the ledger.'
  if (after === 2) return 'The retry is a second payment after Jo reads page 2. Neither page shows it until Jo reloads page 1.'
  return 'The retry adds a row above page 1, so every older row moves down one place. Page 2 repeats '
    + again.map(row).join(' and ')+(missed.includes(retry) ? ' and neither page shows the second Cafe payment.' : '.')
    + (seen < paid ? ' The pages show the Cafe '+times(seen)+'.' : '')
}
