import { closing } from '../engine/target/machine.js'
import { OPENING, dollars, labels, readEvents } from './tape.js'

export const STEPS = ['Before Sam moves','Before Sam closes','After Sam closes']
export const closedLabels = { ...labels, missing:'Not found', closed:'Closed', open:'Still open' }

export function readClosed(code = '') {
  const match = /^([AB_])([1-9]\d{0,4}),([1-9]\d{0,4}),([0-2])$/.exec(code)
  if (!match) return { key:'A', amount:6000, move:6000, after:2 }
  return { key:match[1], amount:+match[2], move:+match[3], after:+match[4] }
}

// Jo pays Sam's Checking with key A. Sam moves money to Savings and closes Checking.
// Jo's retry lands before, between or after Sam's two steps.
export function closeAccount({ key, amount, move, after }) {
  if (!/^[AB_]$/.test(key)) throw RangeError('Invalid retry key')
  if (!Number.isInteger(after) || after < 0 || after > 2) throw RangeError('Invalid retry position')
  for (const cents of [amount, move]) {
    if (!Number.isInteger(cents) || cents < 1 || cents > 99999) throw RangeError('Invalid amount')
  }
  const jo = (try_, k) => ({ actor:'Jo', try:try_, key:k, amount, from:'Jo', to:'Sam', slots:[0,1] })
  const tape = [
    jo(1,'A'),
    { actor:'Sam', step:'move', key:'_', amount:move, from:'Checking', to:'Savings', slots:[1,2] },
    { actor:'Sam', step:'close', close:true }
  ]
  tape.splice(1 + after, 0, jo(2, key))
  const code = tape.map(e => e.close ? 'X' : e.step === 'move' ? 'S'+e.amount : e.key+e.amount).join(',')
  const events = readEvents(closing(OPENING, code), tape)
  const tries = events.filter(e => e.actor === 'Jo')
  const paid = tries.filter(e => e.status === 'paid').length
  return {
    events, paid, total:paid * amount, retry:tries[1], first:tries[0],
    closed:events.some(e => e.status === 'closed'), operation:'closed',
    path:'closed/'+key+amount+','+move+','+after
  }
}

export function explain({ first, retry, total }, { key, after }) {
  if (first.status === 'short') return 'Jo’s first try is more than the $500 wallet holds, so nothing reaches Sam.'
  if (retry.status === 'missing') {
    return key === 'A'
      ? 'Java looks up both accounts before it checks key A. Sam’s Checking is closed, so the retry fails even though Jo paid '
        + dollars(total) + '.'
      : 'Without key A the retry is a new payment, and a closed account can’t receive one. Jo still paid once.'
  }
  if (retry.status === 'repeat') {
    return after < 2 ? 'Jo retries before Sam closes Checking, so key A returns receipt #1.'
      : 'Sam’s Checking still had money, so it stayed open and key A returns receipt #1.'
  }
  if (retry.status === 'paid') return 'Without key A the retry is a new payment, and Sam’s Checking was open when Jo retried. Jo paid twice.'
  return 'Jo’s wallet can’t cover a second payment, so the retry fails for low funds.'
}

