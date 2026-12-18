import { cash, settle } from '../engine/target/machine.js'
import { burst, OPENING, readEvents, settleEvents } from './tape.js'

export const LIMIT = 5

export function readComparison(code = '') {
  const parts = /^([A_])([1-9]\d{0,4}),([1-5])$/.exec(code)
  return parts ? { reuse:parts[1] === 'A', amount:+parts[2], count:+parts[3] }
    : { reuse:true, amount:20000, count:2 }
}

export function compareOperations({ amount, count, reuse }) {
  if (!Number.isInteger(count) || count < 1 || count > LIMIT) throw RangeError('Invalid attempt count')
  const path = 'compare/'+(reuse ? 'A' : '_')+amount+','+count
  // settleEvents validates the amount before any of the three service calls.
  const transfers = settleEvents(settle, burst({ amount, count, reuse }))
  const unkeyed = burst({ amount, count, reuse:false })
  const cashRun = operation => ({
    path, operation,
    events:readEvents(cash(OPENING, amount, count, operation === 'deposit'), unkeyed)
  })
  return [{ path, operation:'transfer', events:transfers }, cashRun('withdraw'), cashRun('deposit')]
}
