import { tapTwice } from '../engine/target/machine.js'
import { OPENING, dollars, readEvents } from './tape.js'

// The three things that keep one key from paying twice, in the order a payment meets them.
export const PARTS = {
  l:{ name:'Wait in line', does:'One tap at a time.', without:'the line' },
  r:{ name:'Look for a receipt', does:'Did this key pay already?', without:'the search' },
  k:{ name:'One payment per key', does:'The database’s own rule.', without:'the rule' }
}
export const EXAMPLES = { 'All three':'0t6000', 'One out':'lt6000', 'Two out':'lkt6000', 'Told no':'ra30000' }

// The parts that are out, or 0. Then t for both taps at once or a for one after the other, and the amount.
export function readParts(code = '') {
  const match = /^(0|(?=[lrk])l?r?k?)([at])([1-9]\d{0,4})$/.exec(code)
  if (!match || +match[3] > OPENING) return readParts(EXAMPLES['All three'])
  return { out:match[1].replace('0', ''), together:match[2] === 't', amount:+match[3] }
}

// Where a tap ends: at the part that stopped it, where the money moves, or at the bottom with a new payment.
const ends = { repeat:'r', error:'k', short:'money', paid:'paid' }
export function tapPay({ out, together, amount }) {
  if (!/^l?r?k?$/.test(out) || !Number.isInteger(amount) || amount < 1 || amount > OPENING) throw RangeError('Invalid run')
  const lines = tapTwice(OPENING, amount, out, together).split(';'), pay = { amount, key:'A' }
  const taps = readEvents(lines.slice(0, 2).join(';'), [pay, pay]).map(tap => ({ ...tap, end:ends[tap.status] }))
  // After an error the app asks what became of the payment. The bank answers with the parts it has left.
  const asked = lines[2] ? readEvents(lines[2], [pay])[0].status : null
  const { wallet, till } = taps[1]
  return { settings:{ out, together, amount }, taps, asked, wallet, till, payments:taps.filter(tap => tap.status === 'paid').length,
    path:'parts/'+(out || '0')+(together ? 't' : 'a')+amount }
}

// Every way to take the bank apart, with the taps at once and one after the other.
export const builds = ['', 'l', 'r', 'k', 'lr', 'lk', 'rk', 'lrk']
export const everyBuild = amount => [true, false].flatMap(together => builds.map(out => tapPay({ out, together, amount })))
export function tally(runs) {
  const twice = runs.filter(run => run.payments > 1).length
  return runs.length+' ways to build it. Jo '+(twice ? 'pays twice in '+twice+'.' : 'never pays twice.')
}

export function story({ settings:{ out, together, amount }, taps:[, second], wallet }) {
  // Without the line, two taps at once have both looked before either is saved.
  const missed = out.includes('r') ? 'Nobody looked for the first receipt' : 'Both taps looked before there was a receipt'
  if (second.status === 'paid') return { title:'Jo paid twice.', reason:missed+', and nothing in the database stopped the second payment.' }
  if (second.status === 'error') return { title:'Paid, then an error.', reason:missed+', so the bank started a second payment. The database refused it, and none of it was saved.' }
  if (second.status === 'short') return { title:'Paid, then told no.', reason:missed+', so the bank tried to take another '+dollars(amount)+'. Jo only had '+dollars(wallet)+' left.' }
  return { title:'Jo paid once.', reason:'The second tap '+(together ? 'waited in line. Then it found the first receipt and got a copy.' : 'found the first receipt and got a copy.')
    +(!out ? '' : out === 'k' ? ' It never reached the missing part.' : out === 'l' ? ' It came later, so nobody had to wait in line.' : ' It never needed the two missing parts.') }
}
