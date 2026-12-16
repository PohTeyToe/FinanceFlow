import { exchange } from '../engine/target/machine.js'
import { burst, settleEvents } from './tape.js'

export function readWallets(code = '') {
  const match = /^([A_])([1-9]\d{0,4}),([1-9]\d{0,4}),([0-3])$/.exec(code)
  if (!match) return { amount:6000, funding:12000, after:1, reuse:true }
  return { amount:+match[2], funding:+match[3], after:+match[4], reuse:match[1] === 'A' }
}

export function twoWallets({ amount, funding, after, reuse }) {
  if (!Number.isInteger(after) || after < 0 || after > 3) throw RangeError('Invalid funding position')
  const tape = burst({ amount, count:3, reuse })
  tape.splice(after, 0, { amount:funding, key:'A' })
  const events = settleEvents((opening, code) => exchange(opening, code, after), tape)
    .map((event,i) => ({ ...event, from:i === after ? 'Sam' : 'Jo', to:i === after ? 'Jo' : 'Sam' }))
  const attempts = events.filter(e => e.from === 'Jo')
  const paid = attempts.filter(e => e.status === 'paid').length
  const path = 'wallets/'+(reuse ? 'A' : '_')+amount+','+funding+','+after
  return { events, paid, total:paid*amount, path }
}
